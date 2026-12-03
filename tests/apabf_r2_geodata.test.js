'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'apabf-r2-geodata.js'), 'utf8');
const CATALOG_URL = 'https://pub-bd10d358eff54c518f29ff3af76f2d55.r2.dev/apabf-dados-geograficos/catalogo.json';
const FILE_BASE = 'https://pub-bd10d358eff54c518f29ff3af76f2d55.r2.dev/apabf-dados-geograficos/';

function harness(fetcher) {
    const context = {
        window: { fetch: fetcher },
        URL: URL,
        Map: Map,
        Set: Set,
        TextDecoder: TextDecoder,
        DataView: DataView,
        Uint8Array: Uint8Array,
        console: console
    };
    vm.runInNewContext(SOURCE, context);
    return context.window.APABFR2;
}

function collection(properties, coordinates) {
    return {
        type: 'FeatureCollection',
        features: [{
            type: 'Feature',
            properties: properties,
            geometry: { type: 'Point', coordinates: coordinates || [-48.5, -28, 0] }
        }]
    };
}

function ok(data) {
    return { ok: true, status: 200, json: async function () { return data; } };
}

test('shares the catalog request and resolves an encoded relative GeoJSON key', async function () {
    const calls = [];
    const catalog = {
        camadas: [{
            esquema: '01_territorio',
            tabela: 'ilha_teste',
            formatos: { geojson: { arquivo: 'Ilha São José.geojson', key: '01_Territorio/Ilha São José & Ponta.geojson' } }
        }]
    };
    const data = collection({ nome: 'Ilha' });
    const api = harness(async function (url, options) {
        calls.push({ url: url, options: options });
        return url === CATALOG_URL ? ok(catalog) : ok(data);
    });

    const [first, second] = await Promise.all([
        api.loadGeoJSON('01_territorio', 'ilha_teste'),
        api.loadGeoJSON('01_TERRITORIO', 'ILHA_TESTE')
    ]);

    assert.equal(first, data);
    assert.equal(second, data);
    assert.deepEqual(calls.map(function (call) { return call.url; }), [
        CATALOG_URL,
        FILE_BASE + '01_Territorio/Ilha%20S%C3%A3o%20Jos%C3%A9%20%26%20Ponta.geojson'
    ]);
    assert.ok(calls.every(function (call) { return call.options.cache === 'default'; }));
});

test('loads and lists GeoJSON layers from any catalog folder', async function () {
    const calls = [];
    const catalog = {
        camadas: [
            {
                esquema: '05_gestao',
                pasta: '05_Gestao',
                tabela: 'zoneamento_apabf',
                formatos: { geojson: { key: '05_Gestao/zoneamento_apabf.geojson' } }
            },
            {
                esquema: '07_licenciamento',
                pasta: '07_licenciamento',
                tabela: 'licenciamento',
                formatos: { geojson: { key: '07_licenciamento/licenciamento.geojson' } }
            }
        ]
    };
    const data = collection({ Zonas: 'Zona de manejo' });
    const api = harness(async function (url) {
        calls.push(url);
        return url === CATALOG_URL ? ok(catalog) : ok(data);
    });

    assert.equal(await api.getLayer('ZONEAMENTO_APABF'), catalog.camadas[0]);
    assert.equal(await api.loadLayer('zoneamento_apabf'), data);
    assert.equal(await api.getLayer('licenciamento'), catalog.camadas[1]);
    assert.equal(await api.loadLayer('licenciamento'), data);
    assert.deepEqual(await api.listLayers(), catalog.camadas);
    assert.deepEqual(calls, [
        CATALOG_URL,
        FILE_BASE + '05_Gestao/zoneamento_apabf.geojson',
        FILE_BASE + '07_licenciamento/licenciamento.geojson'
    ]);
});

test('adds only requested property aliases and derives the fauna details year', async function () {
    const data = collection({ 'nome popular': 'Golfinho', 'data/hora': '21/03/2022 14:15' });
    const api = harness(async function (url) {
        return url === CATALOG_URL
            ? ok({ camadas: [{
                esquema: '03_biodiversidade',
                tabela: 'fauna',
                formatos: { geojson: { key: '03_Biodiversidade/fauna.geojson' } }
            }] })
            : ok(data);
    });

    const loaded = await api.loadGeoJSON('03_biodiversidade', 'fauna', {
        aliases: ['Nome Popular', 'Data/Hora'],
        detailsYearFrom: ['Data/Hora', 'Data']
    });
    assert.equal(loaded.features[0].properties['nome popular'], 'Golfinho');
    assert.equal(loaded.features[0].properties['Nome Popular'], 'Golfinho');
    assert.equal(loaded.features[0].properties.__detailsYear, '2022');
});

test('accepts GeoJSON features with a null geometry', async function () {
    const data = collection({ id: 20 });
    data.features[0].geometry = null;
    const api = harness(async function (url) {
        return url === CATALOG_URL
            ? ok({ camadas: [{
                esquema: '05_gestao',
                tabela: 'redes_de_emalhe',
                formatos: { geojson: { key: '05_Gestao/redes_de_emalhe.geojson' } }
            }] })
            : ok(data);
    });

    const loaded = await api.loadLayer('redes_de_emalhe');
    assert.equal(loaded.features[0].geometry, null);
});

test('allows empty coordinates only when a catalog layer explicitly opts in', async function () {
    const data = collection({ id: 20 });
    data.features[0].geometry = { type: 'MultiPolygon', coordinates: [] };
    const api = harness(async function (url) {
        return url === CATALOG_URL
            ? ok({ camadas: [{
                esquema: '05_gestao',
                tabela: 'instrumentos_legais_poligonos',
                formatos: { geojson: { key: '05_Gestao/instrumentos_legais_poligonos.geojson' } }
            }] })
            : ok(data);
    });

    await assert.rejects(api.loadLayer('instrumentos_legais_poligonos'), /coordenadas vazias/);
    const loaded = await api.loadLayer('instrumentos_legais_poligonos', { allowEmptyGeometry: true });
    assert.deepEqual(loaded.features[0].geometry, { type: 'MultiPolygon', coordinates: [] });
});

test('restores legacy fishing property names from normalized R2 attributes', async function () {
    const data = collection({
        id: 22,
        'área': 123,
        'instrumento legal': 'Lei municipal',
        'descrição': 'Regra publicada',
        'abrangência': 'Laguna',
        'tipo': 'Redes de emalhe',
        'legenda': 'Restrição pesqueira'
    });
    const api = harness(async function (url) {
        return url === CATALOG_URL
            ? ok({ camadas: [{
                esquema: '05_gestao',
                pasta: '05_Gestao',
                tabela: 'arrasto',
                formatos: { geojson: { key: '05_Gestao/arrasto.geojson' } }
            }] })
            : ok(data);
    });

    const loaded = await api.loadLayer('arrasto', {
        aliases: {
            fid: 'ID',
            Shape_Area: 'Área',
            'Instrumento Legal': 'Instrumento Legal',
            'Descrição': 'Descrição',
            'Abrangência': 'Abrangência',
            Tipo: 'Tipo',
            Legenda: 'Legenda'
        }
    });
    assert.equal(loaded.features[0].properties.fid, 22);
    assert.equal(loaded.features[0].properties.Shape_Area, 123);
    assert.equal(loaded.features[0].properties['Instrumento Legal'], 'Lei municipal');
    assert.equal(loaded.features[0].properties['Descrição'], 'Regra publicada');
    assert.equal(loaded.features[0].properties['Abrangência'], 'Laguna');
    assert.equal(loaded.features[0].properties.Tipo, 'Redes de emalhe');
    assert.equal(loaded.features[0].properties.Legenda, 'Restrição pesqueira');
});

test('loads, decodes, deduplicates, and restores null fields from indexed MVT tiles', async function () {
    const calls = [];
    const catalog = {
        camadas: [{
            esquema: '03_biodiversidade',
            pasta: '03_Biodiversidade',
            tabela: 'ocorrencias_fauna_individual_2015_2025',
            formatos: { geojson: { key: '03_Biodiversidade/fauna.geojson' } },
            visualizacao: {
                mvt: {
                    key: '03_Biodiversidade/fauna/tiles/v1/{z}/{x}/{y}.pbf',
                    layer: 'ocorrencias',
                    extent: 4096,
                    min_zoom: 1,
                    max_zoom: 14,
                    cluster_max_zoom: 13,
                    detail_zoom: 14,
                    feature_count: 1,
                    bounds: [-49, -29, -48, -27],
                    tile_index: { '1': ['1/1'] },
                    filter_values: { species: ['Spheniscus magellanicus'] }
                }
            }
        }]
    };
    const tileBytes = Buffer.from(
        '1a670a0b6f636f7272656e636961731215080712080100020103030002180122050980108020' +
        '1a0d5f5f6e756c6c5f6669656c64731a05636f756e741a0269641a046e616d652202280322' +
        '040a024131220a0a085b226e6f7461225d22060a04746573742880207802',
        'hex'
    );
    const api = harness(async function (url) {
        calls.push(url);
        if (url === CATALOG_URL) {
            return ok(catalog);
        }
        return {
            ok: true,
            status: 200,
            arrayBuffer: async function () {
                return tileBytes.buffer.slice(
                    tileBytes.byteOffset,
                    tileBytes.byteOffset + tileBytes.byteLength
                );
            }
        };
    });

    const source = await api.getVectorTileSource('ocorrencias_fauna_individual_2015_2025');
    const [feature] = await api.loadVectorTile(
        'ocorrencias_fauna_individual_2015_2025',
        1,
        1,
        1
    );
    const repeated = await api.loadVectorTile(
        'ocorrencias_fauna_individual_2015_2025',
        1,
        1,
        1
    );

    assert.equal(source.featureCount, 1);
    assert.deepEqual(source.filterValues.species, ['Spheniscus magellanicus']);
    assert.equal(feature.id, 7);
    assert.equal(feature.properties.id, 'A1');
    assert.equal(feature.properties.count, 3);
    assert.equal(feature.properties.nota, null);
    assert.equal(feature.geometry.type, 'Point');
    assert.equal(feature.geometry.coordinates[0], 45);
    assert.ok(Math.abs(feature.geometry.coordinates[1] + 66.51326044311186) < 1e-10);
    assert.equal(repeated, await api.loadVectorTile(
        'ocorrencias_fauna_individual_2015_2025',
        1,
        1,
        1
    ));
    assert.equal(calls.length, 2);
    assert.equal(
        calls[1],
        FILE_BASE + '03_Biodiversidade/fauna/tiles/v1/1/1/1.pbf'
    );
    assert.equal(
        (await api.loadVectorTile('ocorrencias_fauna_individual_2015_2025', 1, 0, 0)).length,
        0
    );
    assert.equal(calls.length, 2);
});

test('preserves path styles for geometries inside GeometryCollections', function () {
    const api = harness(async function () {
        return ok({ camadas: [] });
    });
    const styles = [];
    const group = {
        feature: {
            type: 'Feature',
            properties: { Zonas: 'Zona de uso restrito' },
            geometry: {
                type: 'GeometryCollection',
                geometries: [
                    { type: 'MultiPolygon', coordinates: [] },
                    { type: 'LineString', coordinates: [] }
                ]
            }
        },
        eachLayer: function (callback) {
            callback({
                setStyle: function (style) { styles.push(style.geometry); }
            });
            callback({
                setStyle: function (style) { styles.push(style.geometry); }
            });
        }
    };
    const layer = {
        options: {
            style: function (feature) {
                return { geometry: feature.geometry.type, zone: feature.properties.Zonas };
            }
        },
        eachLayer: function (callback) { callback(group); }
    };

    api.styleGeometryCollections(layer);
    assert.deepEqual(styles, ['MultiPolygon', 'LineString']);
});

test('rejects missing layers, bucket-prefixed keys, malformed GeoJSON, and out-of-range coordinates', async function () {
    const missing = harness(async function () {
        return ok({ camadas: [] });
    });
    await assert.rejects(missing.loadGeoJSON('05_gestao', 'ausente'), /não consta no catálogo/);

    const badKey = harness(async function (url) {
        return url === CATALOG_URL
            ? ok({ camadas: [{
                esquema: '05_gestao',
                tabela: 'camada',
                formatos: { geojson: { key: 'apabf-dados-geograficos/05_Gestao/camada.geojson' } }
            }] })
            : ok(collection({ nome: 'invalida' }));
    });
    await assert.rejects(badKey.loadGeoJSON('05_gestao', 'camada'), /chave.*relativa/i);

    const badGeometry = harness(async function (url) {
        return url === CATALOG_URL
            ? ok({ camadas: [{
                esquema: '05_gestao',
                tabela: 'camada',
                formatos: { geojson: { key: '05_Gestao/camada.geojson' } }
            }] })
            : ok(collection({ nome: 'invalida' }, [250, -28]));
    });
    await assert.rejects(badGeometry.loadGeoJSON('05_gestao', 'camada'), /coordenadas inválidas/);
});
