import gzip
import importlib.util
import json
import sqlite3
import struct
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT_PATH = ROOT / "scripts" / "build_fauna_mvt_tiles.py"
SPEC = importlib.util.spec_from_file_location("fauna_mvt_builder", SCRIPT_PATH)
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)


def point_blob(longitude, latitude):
    return (
        b"GP"
        + bytes((0, 1))
        + struct.pack("<i", 4674)
        + bytes((1,))
        + struct.pack("<I", 1)
        + struct.pack("<dd", longitude, latitude)
    )


def read_varint(data, offset):
    value = 0
    multiplier = 1
    while True:
        byte = data[offset]
        offset += 1
        value += (byte & 0x7F) * multiplier
        if byte < 0x80:
            return value, offset
        multiplier *= 128


def mvt_feature_count(tile):
    offset = 0
    count = 0
    while offset < len(tile):
        key, offset = read_varint(tile, offset)
        field = key >> 3
        wire = key & 7
        if wire == 2:
            size, offset = read_varint(tile, offset)
            end = offset + size
            if field == 3:
                layer_offset = offset
                while layer_offset < end:
                    layer_key, layer_offset = read_varint(tile, layer_offset)
                    layer_field = layer_key >> 3
                    layer_wire = layer_key & 7
                    if layer_wire == 2:
                        feature_size, layer_offset = read_varint(tile, layer_offset)
                        if layer_field == 2:
                            count += 1
                        layer_offset += feature_size
                    elif layer_wire == 0:
                        _, layer_offset = read_varint(tile, layer_offset)
                    else:
                        raise AssertionError("Unexpected MVT field encoding")
            offset = end
        elif wire == 0:
            _, offset = read_varint(tile, offset)
        else:
            raise AssertionError("Unexpected MVT field encoding")
    return count


class FaunaMvtBuilderTests(unittest.TestCase):
    def create_gpkg(self, path):
        connection = sqlite3.connect(path)
        connection.executescript(
            """
            CREATE TABLE gpkg_contents (
                table_name TEXT, data_type TEXT, min_x REAL, min_y REAL,
                max_x REAL, max_y REAL, srs_id INTEGER
            );
            CREATE TABLE gpkg_geometry_columns (
                table_name TEXT, column_name TEXT, geometry_type_name TEXT,
                srs_id INTEGER
            );
            CREATE TABLE "ocorrencias_fauna_individual_apabf_2015-2025" (
                fid INTEGER PRIMARY KEY, geom BLOB,
                "Identificador da ocorrência" TEXT, "Data/Hora" TEXT,
                "Espécies - Espécie" TEXT, "Nome Popular" TEXT,
                "Cidade" TEXT, "Condição" TEXT
            );
            INSERT INTO gpkg_contents VALUES (
                'ocorrencias_fauna_individual_apabf_2015-2025',
                'features', -48.601, -28.001, -48.6, -28.0, 4674
            );
            INSERT INTO gpkg_geometry_columns VALUES (
                'ocorrencias_fauna_individual_apabf_2015-2025',
                'geom', 'POINT', 4674
            );
            """
        )
        connection.executemany(
            'INSERT INTO "ocorrencias_fauna_individual_apabf_2015-2025" '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [
                (
                    1,
                    point_blob(-48.6, -28.0),
                    "APABF-1",
                    "20/10/2015 10:33",
                    "Spheniscus magellanicus",
                    "Pinguim-de-Magalhães",
                    "Imbituba",
                    None,
                ),
                (
                    2,
                    point_blob(-48.6001, -28.0001),
                    "APABF-2",
                    "2024-06-15",
                    "Chelonia mydas",
                    "Tartaruga-verde",
                    "Garopaba",
                    "Vivo",
                ),
            ],
        )
        connection.commit()
        connection.close()

    def test_builds_gzipped_cluster_and_detail_tiles_and_updates_the_existing_catalog(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            gpkg = root / "fauna.gpkg"
            output = root / "tiles"
            output.mkdir()
            self.create_gpkg(gpkg)
            catalog = {
                "camadas": [{
                    "esquema": "03_biodiversidade",
                    "pasta": "03_Biodiversidade",
                    "tabela": "ocorrencias_fauna_individual_2015_2025",
                    "formatos": {
                        "geojson": {
                            "key": "03_Biodiversidade/ocorrencias.geojson"
                        }
                    },
                }]
            }

            result = BUILDER.build(gpkg, output, catalog_override=catalog)

            self.assertEqual(result["records_preserved"], 2)
            self.assertGreater(result["tile_count"], 0)
            updated_catalog = json.loads((output / "catalogo.json").read_text(encoding="utf-8"))
            layer = updated_catalog["camadas"][0]
            self.assertIn("geojson", layer["formatos"])
            mvt = layer["visualizacao"]["mvt"]
            self.assertEqual(mvt["feature_count"], 2)
            self.assertEqual(mvt["detail_zoom"], BUILDER.DETAIL_ZOOM)
            self.assertIn("Spheniscus magellanicus", mvt["filter_values"]["species"])
            self.assertIn("Tartaruga-verde", mvt["filter_values"]["common"])
            self.assertEqual(len(mvt["tile_index"]["1"]), 1)

            manifest = json.loads((output / "upload-manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["record_count"], 2)
            self.assertTrue(all(
                item["content_encoding"] == "gzip"
                for item in manifest["objects"]
            ))
            detail_tiles = [
                output / item["file"]
                for item in manifest["objects"]
                if f"/{BUILDER.DETAIL_ZOOM}/" in item["key"]
            ]
            self.assertGreater(len(detail_tiles), 0)
            decoded_detail_count = sum(
                mvt_feature_count(gzip.decompress(tile.read_bytes()))
                for tile in detail_tiles
            )
            self.assertEqual(decoded_detail_count, 2)
            self.assertTrue(all(tile.read_bytes()[:2] == b"\x1f\x8b" for tile in detail_tiles))


if __name__ == "__main__":
    unittest.main()
