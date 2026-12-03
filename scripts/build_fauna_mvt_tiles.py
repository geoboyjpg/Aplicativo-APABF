#!/usr/bin/env python3
"""Build versioned, static MVT tiles from the fauna GeoPackage for manual R2 upload."""

import argparse
import datetime as dt
import gzip
import hashlib
import json
import math
import re
import sqlite3
import struct
import urllib.request
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_GPKG = (
    ROOT
    / "ocorrencias_fauna_2015-2025"
    / "ocorrencias_fauna_individual_apabf_2015-2025.gpkg"
)
GEODATA_SERVICE = ROOT / "apabf-r2-geodata.js"
CATALOG_PATTERN = re.compile(r"var CATALOG_URL = '([^']+)'")
TABLE = "ocorrencias_fauna_individual_2015_2025"
MVT_LAYER = "ocorrencias"
EXTENT = 4096
MIN_ZOOM = 1
CLUSTER_MAX_ZOOM = 13
DETAIL_ZOOM = 14
CLUSTER_RADIUS_PIXELS = 56

FILTER_FIELDS = {
    "species": (
        "Espécies - Espécie",
        "OFAI - Espécie do indivíduo",
        "Necropsia - Espécie do indivíduo",
    ),
    "common": ("Nome Popular",),
    "taxonomicClass": ("Espécies - Classe",),
    "city": ("Cidade",),
    "segment": ("Trecho",),
    "institution": ("Instituição executora",),
    "condition": ("Condição",),
    "sex": ("OFAI - Sexo", "Necropsia - Sexo"),
    "developmentStage": (
        "Estágio de desenvolvimento",
        "OFAI - Estágio de desenvolvimento",
    ),
    "threatened": ("Espécie ameaçada",),
}


def compact_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def read_catalog_url():
    source = GEODATA_SERVICE.read_text(encoding="utf-8")
    match = CATALOG_PATTERN.search(source)
    if not match:
        raise ValueError("Não foi possível localizar a URL do catálogo no APABFR2.")
    return match.group(1)


def fetch_catalog(url):
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "APABF-GeoData-Builder/1.0",
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        if response.status != 200:
            raise ValueError(f"O catálogo respondeu com HTTP {response.status}.")
        catalog = json.load(response)
    if not isinstance(catalog.get("camadas"), list):
        raise ValueError("O catálogo público não possui uma lista válida de camadas.")
    return catalog


def gpkg_point(blob):
    if blob is None:
        raise ValueError("Uma ocorrência não possui geometria.")
    data = bytes(blob)
    if len(data) < 29 or data[:2] != b"GP":
        raise ValueError("Cabeçalho de geometria GeoPackage inválido.")

    flags = data[3]
    if flags & 0x10:
        raise ValueError("Uma ocorrência possui uma geometria vazia.")
    envelope_size = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}.get((flags >> 1) & 7)
    if envelope_size is None:
        raise ValueError("Envelope de geometria GeoPackage incompatível.")
    offset = 8 + envelope_size
    if len(data) < offset + 21:
        raise ValueError("Geometria GeoPackage truncada.")

    byte_order = "<" if data[offset] == 1 else ">"
    geometry_type = struct.unpack_from(byte_order + "I", data, offset + 1)[0] % 1000
    if geometry_type != 1:
        raise ValueError("A camada de origem deve conter somente pontos.")
    longitude, latitude = struct.unpack_from(byte_order + "dd", data, offset + 5)
    if not (
        math.isfinite(longitude)
        and math.isfinite(latitude)
        and -180 <= longitude <= 180
        and -90 <= latitude <= 90
    ):
        raise ValueError("Uma ocorrência possui coordenadas inválidas.")
    return longitude, latitude


def details_year(properties):
    for field in ("Data/Hora", "Data"):
        text = str(properties.get(field) or "").strip()
        for date_format in ("%d/%m/%Y %H:%M", "%d/%m/%Y", "%Y-%m-%d"):
            try:
                return str(dt.datetime.strptime(text, date_format).year)
            except ValueError:
                pass
    return "sem-data"


def project_to_world(longitude, latitude, zoom):
    latitude = max(-85.0511287798066, min(85.0511287798066, latitude))
    scale = 256 * (1 << zoom)
    x = (longitude + 180) / 360 * scale
    sine = math.sin(math.radians(latitude))
    y = (0.5 - math.log((1 + sine) / (1 - sine)) / (4 * math.pi)) * scale
    return x, y


def tile_coordinates(world_x, world_y, zoom):
    tile_count = 1 << zoom
    pixel_x = world_x % 256
    pixel_y = world_y % 256
    tile_x = min(tile_count - 1, max(0, int(world_x // 256)))
    tile_y = min(tile_count - 1, max(0, int(world_y // 256)))
    x = min(EXTENT, max(0, round(pixel_x / 256 * EXTENT)))
    y = min(EXTENT, max(0, round(pixel_y / 256 * EXTENT)))
    return tile_x, tile_y, x, y


def encode_varint(value):
    if value < 0:
        raise ValueError("MVT varints devem ser não negativos.")
    encoded = bytearray()
    while value > 0x7F:
        encoded.append((value & 0x7F) | 0x80)
        value >>= 7
    encoded.append(value)
    return bytes(encoded)


def encode_key(field_number, wire_type):
    return encode_varint((field_number << 3) | wire_type)


def encode_bytes_field(field_number, value):
    return encode_key(field_number, 2) + encode_varint(len(value)) + value


def encode_string_field(field_number, value):
    return encode_bytes_field(field_number, value.encode("utf-8"))


def zigzag(value):
    return (value << 1) ^ (value >> 63)


def encode_mvt_value(value):
    if isinstance(value, bool):
        return encode_key(7, 0) + encode_varint(int(value))
    if isinstance(value, int):
        if value < 0:
            return encode_key(6, 0) + encode_varint(zigzag(value))
        return encode_key(5, 0) + encode_varint(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Atributo numérico não finito no GeoPackage.")
        return encode_key(3, 1) + struct.pack("<d", value)
    if isinstance(value, str):
        return encode_string_field(1, value)
    raise ValueError(f"Tipo de atributo MVT incompatível: {type(value).__name__}.")


def encode_point_geometry(x, y):
    return encode_varint(9) + encode_varint(zigzag(x)) + encode_varint(zigzag(y))


def encode_feature(feature, key_indexes, value_indexes):
    encoded = bytearray()
    encoded += encode_key(1, 0) + encode_varint(feature["id"])
    tags = []
    for key, value in feature["properties"].items():
        if value is None:
            continue
        tags.extend((key_indexes[key], value_indexes[(type(value).__name__, value)]))
    if tags:
        encoded += encode_bytes_field(2, b"".join(encode_varint(tag) for tag in tags))
    encoded += encode_key(3, 0) + encode_varint(1)
    encoded += encode_bytes_field(
        4,
        encode_point_geometry(feature["point"][0], feature["point"][1]),
    )
    return encode_bytes_field(2, bytes(encoded))


def encode_mvt_tile(features):
    keys = sorted(
        {
            key
            for feature in features
            for key, value in feature["properties"].items()
            if value is not None
        }
    )
    unique_values = {}
    for feature in features:
        for value in feature["properties"].values():
            if value is not None:
                unique_values[(type(value).__name__, value)] = value
    value_keys = sorted(
        unique_values,
        key=lambda item: (item[0], str(item[1])),
    )
    key_indexes = {key: index for index, key in enumerate(keys)}
    value_indexes = {key: index for index, key in enumerate(value_keys)}

    layer = bytearray()
    layer += encode_string_field(1, MVT_LAYER)
    for feature in features:
        layer += encode_feature(feature, key_indexes, value_indexes)
    for key in keys:
        layer += encode_string_field(3, key)
    for value_key in value_keys:
        layer += encode_bytes_field(4, encode_mvt_value(unique_values[value_key]))
    layer += encode_key(5, 0) + encode_varint(EXTENT)
    layer += encode_key(15, 0) + encode_varint(2)
    return encode_bytes_field(3, bytes(layer))


def filter_value_index(records):
    values = {}
    for group, fields in FILTER_FIELDS.items():
        distinct = set()
        for record in records:
            for field in fields:
                value = record["properties"].get(field)
                if value is not None and str(value).strip():
                    distinct.add(str(value).strip())
        values[group] = sorted(
            distinct,
            key=lambda value: value.casefold(),
        )
    return values


def read_records(connection, table, geometry_column):
    rows = connection.execute(f'SELECT * FROM "{table}"').fetchall()
    if not rows:
        raise ValueError("A camada de ocorrências está vazia.")

    records = []
    occurrence_ids = set()
    columns = [description[0] for description in connection.execute(f'SELECT * FROM "{table}" LIMIT 0').description]
    if "Identificador da ocorrência" not in columns:
        raise ValueError("O campo Identificador da ocorrência não existe na origem.")

    for row in rows:
        values = dict(zip(columns, row))
        point = gpkg_point(values[geometry_column])
        occurrence_id = str(values.get("Identificador da ocorrência") or "").strip()
        if not occurrence_id or occurrence_id in occurrence_ids:
            raise ValueError("Há identificadores de ocorrência vazios ou duplicados.")
        occurrence_ids.add(occurrence_id)

        properties = {
            key: value
            for key, value in values.items()
            if key != geometry_column
        }
        properties["fid"] = int(values["fid"])
        null_fields = [key for key, value in properties.items() if value is None]
        if null_fields:
            properties["__null_fields"] = compact_json(null_fields)
        properties["__detailsYear"] = details_year(properties)
        record = {
            "id": int(values["fid"]),
            "point": point,
            "properties": properties,
        }
        records.append(record)
    if len(records) != len(occurrence_ids):
        raise ValueError("A quantidade de feições não corresponde aos IDs científicos.")
    return records


def add_feature_to_tile(tiles, zoom, longitude, latitude, feature_id, properties):
    world_x, world_y = project_to_world(longitude, latitude, zoom)
    tile_x, tile_y, point_x, point_y = tile_coordinates(world_x, world_y, zoom)
    tiles[zoom][(tile_x, tile_y)].append({
        "id": feature_id,
        "point": (point_x, point_y),
        "properties": properties,
    })


def build_cluster_tiles(records):
    tiles = defaultdict(lambda: defaultdict(list))
    for zoom in range(MIN_ZOOM, CLUSTER_MAX_ZOOM + 1):
        clusters = defaultdict(list)
        for record in records:
            world_x, world_y = project_to_world(*record["point"], zoom)
            cell = (
                math.floor(world_x / CLUSTER_RADIUS_PIXELS),
                math.floor(world_y / CLUSTER_RADIUS_PIXELS),
            )
            clusters[cell].append((world_x, world_y))
        for cell, points in clusters.items():
            center_x = sum(point[0] for point in points) / len(points)
            center_y = sum(point[1] for point in points) / len(points)
            tile_x, tile_y, point_x, point_y = tile_coordinates(center_x, center_y, zoom)
            cluster_id = ((cell[0] & 0xFFFFFFFF) << 32) | (cell[1] & 0xFFFFFFFF)
            tiles[zoom][(tile_x, tile_y)].append({
                "id": cluster_id,
                "point": (point_x, point_y),
                "properties": {
                    "__cluster": True,
                    "cluster_count": len(points),
                },
            })
    return tiles


def build_detail_tiles(records):
    tiles = defaultdict(lambda: defaultdict(list))
    for record in records:
        properties = dict(record["properties"])
        add_feature_to_tile(
            tiles,
            DETAIL_ZOOM,
            *record["point"],
            record["id"],
            properties,
        )
    return tiles


def safe_relative_key(key):
    segments = key.split("/")
    if (
        not key
        or key.startswith("/")
        or "\\" in key
        or any(segment in ("", ".", "..") for segment in segments)
    ):
        raise ValueError("O catálogo contém uma chave R2 inválida.")
    return key


def find_catalog_layer(catalog):
    matches = [
        layer
        for layer in catalog["camadas"]
        if layer.get("tabela") == TABLE
        and str(layer.get("esquema", "")).lower() == "03_biodiversidade"
    ]
    if len(matches) != 1:
        raise ValueError("A camada de ocorrências não foi encontrada sem ambiguidade no catálogo.")
    layer = matches[0]
    if not isinstance(layer.get("pasta"), str) or not layer["pasta"]:
        raise ValueError("A camada do catálogo não contém sua pasta R2.")
    return layer


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_tile_files(output_dir, key_prefix, tiles):
    index = {}
    manifest_objects = []
    sizes = []
    for zoom in sorted(tiles):
        available = []
        for (tile_x, tile_y), features in sorted(tiles[zoom].items()):
            key = f"{key_prefix}/{zoom}/{tile_x}/{tile_y}.pbf"
            relative_key = safe_relative_key(key)
            tile_path = output_dir.joinpath(*relative_key.split("/"))
            tile_path.parent.mkdir(parents=True, exist_ok=True)
            compressed = gzip.compress(encode_mvt_tile(features), mtime=0)
            tile_path.write_bytes(compressed)
            available.append(f"{tile_x}/{tile_y}")
            sizes.append(len(compressed))
            manifest_objects.append({
                "key": relative_key,
                "file": tile_path.relative_to(output_dir).as_posix(),
                "content_type": "application/vnd.mapbox-vector-tile",
                "content_encoding": "gzip",
                "cache_control": "public, max-age=31536000, immutable",
            })
        index[str(zoom)] = available
    return index, manifest_objects, sizes


def build(gpkg_path, output_dir, catalog_url=None, catalog_override=None):
    gpkg_path = Path(gpkg_path).resolve()
    output_dir = Path(output_dir).resolve()
    if not gpkg_path.is_file():
        raise ValueError(f"GeoPackage não encontrado: {gpkg_path}")
    output_dir.mkdir(parents=True, exist_ok=True)
    if any(output_dir.iterdir()):
        raise ValueError("O diretório de saída deve estar vazio para evitar sobrescrever artefatos.")

    if catalog_override is None:
        catalog_url = catalog_url or read_catalog_url()
        catalog = fetch_catalog(catalog_url)
    else:
        catalog = json.loads(json.dumps(catalog_override))
    layer = find_catalog_layer(catalog)
    connection = sqlite3.connect(gpkg_path)
    connection.row_factory = sqlite3.Row
    try:
        feature_layers = connection.execute(
            "SELECT table_name, min_x, min_y, max_x, max_y, srs_id "
            "FROM gpkg_contents WHERE data_type = 'features'"
        ).fetchall()
        if len(feature_layers) != 1:
            raise ValueError(f"Esperada uma camada de feições no GeoPackage; encontradas {len(feature_layers)}.")
        metadata = feature_layers[0]
        geometry = connection.execute(
            "SELECT column_name, geometry_type_name, srs_id "
            "FROM gpkg_geometry_columns WHERE table_name = ?",
            (metadata["table_name"] if metadata else "",),
        ).fetchone()
        if not metadata or not geometry or geometry["geometry_type_name"].upper() != "POINT":
            raise ValueError("O GeoPackage não contém uma camada de pontos compatível.")
        if metadata["srs_id"] not in (4326, 4674) or geometry["srs_id"] not in (4326, 4674):
            raise ValueError("O GeoPackage precisa usar coordenadas geográficas EPSG:4326 ou EPSG:4674.")
        source_table = metadata["table_name"]
        records = read_records(connection, source_table, geometry["column_name"])
        row_count = connection.execute(
            f'SELECT COUNT(*) FROM "{source_table}"'
        ).fetchone()[0]
        if row_count != len(records):
            raise ValueError("A geração não preservaria todos os registros do GeoPackage.")
    finally:
        connection.close()

    source_hash = sha256_file(gpkg_path)
    tile_prefix = safe_relative_key(
        layer["pasta"] + "/" + layer["tabela"] + "/tiles/" + source_hash[:16]
    )
    all_tiles = build_cluster_tiles(records)
    detail_tiles = build_detail_tiles(records)
    for zoom, by_tile in detail_tiles.items():
        all_tiles[zoom] = by_tile
    tile_index, tile_objects, tile_sizes = write_tile_files(
        output_dir,
        tile_prefix,
        all_tiles,
    )

    filter_values = filter_value_index(records)
    layer["visualizacao"] = layer.get("visualizacao") or {}
    layer["visualizacao"]["mvt"] = {
        "key": tile_prefix + "/{z}/{x}/{y}.pbf",
        "layer": MVT_LAYER,
        "extent": EXTENT,
        "min_zoom": MIN_ZOOM,
        "max_zoom": DETAIL_ZOOM,
        "cluster_max_zoom": CLUSTER_MAX_ZOOM,
        "detail_zoom": DETAIL_ZOOM,
        "content_type": "application/vnd.mapbox-vector-tile",
        "content_encoding": "gzip",
        "feature_count": len(records),
        "bounds": [
            metadata["min_x"],
            metadata["min_y"],
            metadata["max_x"],
            metadata["max_y"],
        ],
        "tile_index": tile_index,
        "filter_values": filter_values,
    }

    catalog_path = output_dir / "catalogo.json"
    catalog_path.write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    manifest = {
        "source": str(gpkg_path),
        "source_sha256": source_hash,
        "record_count": len(records),
        "tile_count": len(tile_objects),
        "tile_bytes_compressed": sum(tile_sizes),
        "tile_bytes_largest": max(tile_sizes, default=0),
        "catalog_object": {
            "key": "catalogo.json",
            "file": "catalogo.json",
            "content_type": "application/json",
            "cache_control": "no-cache",
        },
        "objects": tile_objects,
    }
    (output_dir / "upload-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    return {
        "records_preserved": len(records),
        "source_bytes": gpkg_path.stat().st_size,
        "source_sha256": source_hash,
        "tile_count": len(tile_objects),
        "tile_bytes_compressed": sum(tile_sizes),
        "tile_bytes_largest": max(tile_sizes, default=0),
        "catalog_bytes": catalog_path.stat().st_size,
        "output_directory": str(output_dir),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gpkg", type=Path, default=DEFAULT_GPKG)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--catalog-url", default=None)
    args = parser.parse_args()
    print(json.dumps(build(args.gpkg, args.output_dir, args.catalog_url), indent=2))


if __name__ == "__main__":
    main()
