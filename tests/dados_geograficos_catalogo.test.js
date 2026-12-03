'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');

function loadCatalogParser() {
    const context = { window: {}, URL: URL };
    const source = fs.readFileSync(path.join(ROOT, 'dados-geograficos-catalogo.js'), 'utf8');
    vm.runInNewContext(source, context);
    return context.window.DADOS_GEOGRAFICOS_CATALOGO;
}

test('groups catalog folders dynamically, formats friendly names, and encodes public object keys', function () {
    const parser = loadCatalogParser();
    const catalog = parser.parse({
        titulo: 'Dados geográficos da APABF',
        fonte_oficial: 'Neon/PostGIS',
        gerado_em: '2026-11-30T10:00:00-03:00',
        camadas: [
            {
                pasta: '01_Territorio',
                tabela: 'ilhas_poligonos',
                formatos: {
                    geojson: { arquivo: 'limite da área.geojson', key: '01_Territorio/limite da área.geojson' },
                    kml: { arquivo: 'limite.kml', key: '01_Territorio/limite.kml' },
                    gpkg: { arquivo: 'limite.gpkg', key: '01_Territorio/limite.gpkg' },
                    shapefile: { arquivo: 'limite.zip', key: '01_Territorio/limite.zip' }
                }
            },
            ...[
                '02_Meio_fisico',
                '03_Biodiversidade',
                '04_Socioambiental',
                '05_Gestao',
                '06_Infraestrutura'
            ].map(function (pasta, index) {
                return {
                    pasta: pasta,
                    tabela: 'camada_' + index,
                    formatos: {}
                };
            }),
            {
                pasta: '07_licenciamento',
                esquema: '07_licenciamento',
                tabela: 'licenciamento',
                formatos: {
                    shapefile: { arquivo: 'restrito.zip', key: '07_licenciamento/restrito.zip' }
                }
            }
        ]
    }, 'https://dados.example.r2.dev/');

    assert.equal(catalog.categories.length, 7);
    assert.deepEqual(Array.from(catalog.categories, function (category) { return category.layers.length; }), [1, 1, 1, 1, 1, 1, 1]);
    assert.equal(catalog.categories[0].label, 'Território');
    assert.equal(catalog.categories[0].layers[0].name, 'Ilhas (polígonos)');
    assert.equal(catalog.categories[0].layers[0].table, 'ilhas_poligonos');
    assert.equal(catalog.categories[6].label, 'Licenciamento');
    assert.equal(catalog.categories[6].layers[0].name, 'Licenciamento');
    assert.deepEqual(
        Array.from(catalog.categories[0].layers[0].formats, function (format) { return format.key; }),
        ['geojson', 'kml', 'geopackage', 'shapefile']
    );
    assert.equal(
        catalog.categories[0].layers[0].formats[0].url,
        'https://dados.example.r2.dev/01_Territorio/limite%20da%20%C3%A1rea.geojson'
    );
    assert.equal(catalog.source, 'Neon/PostGIS');
    assert.equal(catalog.generatedAt, '2026-11-30T10:00:00-03:00');
});

test('parses the current 16-layer schema and avoids duplicating the R2 subfolder prefix', function () {
    const parser = loadCatalogParser();
    const layerTables = [
        ['01_Territorio', 'ilhas_poligonos'],
        ['01_Territorio', 'ilhas_pontos'],
        ['01_Territorio', 'municipios_apabf'],
        ['02_Meio_fisico', 'lagoas'],
        ['03_Biodiversidade', 'ocorrencias_fauna_individual_2015_2025'],
        ['04_Socioambiental', 'sitios_arqueologicos'],
        ['05_Gestao', 'areas_refugio'],
        ['05_Gestao', 'instrumentos_legais_linhas'],
        ['05_Gestao', 'instrumentos_legais_poligonos'],
        ['05_Gestao', 'limites_apabf_linha_adaptado'],
        ['05_Gestao', 'limites_apabf_linha_revisado'],
        ['05_Gestao', 'limites_apabf_poligono_adaptado'],
        ['05_Gestao', 'limites_apabf_poligono_revisado'],
        ['05_Gestao', 'zoneamento_apabf'],
        ['06_Infraestrutura', 'ocorrencias_trilhas'],
        ['06_Infraestrutura', 'trilhas_apabf']
    ];
    const catalog = parser.parse({
        titulo: 'Catalogo de Dados Geograficos da APA da Baleia Franca',
        fonte_oficial: 'Neon/PostGIS',
        gerado_em: '2026-11-30T13:24:57.586767+00:00',
        formatos: ['GeoJSON', 'KML', 'GeoPackage', 'Shapefile ZIP'],
        camadas: layerTables.map(function ([pasta, tabela], index) {
            const formatos = {
                geojson: { arquivo: tabela + '.geojson', key: pasta + '/' + tabela + '.geojson' },
                kml: { arquivo: tabela + '.kml', key: pasta + '/' + tabela + '.kml' },
                gpkg: { arquivo: tabela + '.gpkg', key: pasta + '/' + tabela + '.gpkg' },
                shapefile: { arquivo: tabela + '.zip', key: pasta + '/' + tabela + '.zip' }
            };
            if (index === 0) {
                Object.values(formatos).forEach(function (format) {
                    format.key = 'apabf-dados-geograficos/' + format.key;
                });
            }
            return {
                esquema: pasta.toLocaleLowerCase('pt-BR'),
                        tabela: tabela,
                        pasta: pasta,
                        formatos: formatos
            };
        })
    }, 'https://dados.example.r2.dev/apabf-dados-geograficos/');

    assert.equal(catalog.categories.reduce(function (count, category) {
        return count + category.layers.length;
    }, 0), 16);
    assert.deepEqual(
        Array.from(catalog.categories, function (category) { return category.layers.length; }),
                [3, 1, 1, 1, 8, 2]
    );
    catalog.categories.forEach(function (category) {
        category.layers.forEach(function (layer) {
            assert.equal(layer.formats.length, 4, layer.name);
            layer.formats.forEach(function (format) {
                assert.equal(new URL(format.url).pathname.startsWith('/apabf-dados-geograficos/'), true);
                assert.equal(new URL(format.url).pathname.includes('/apabf-dados-geograficos/apabf-dados-geograficos/'), false);
            });
        });
    });
});

test('does not expose malformed, unsafe, or unsupported format links', function () {
    const parser = loadCatalogParser();
    const catalog = parser.parse({
        camadas: [{
            pasta: '01_Territorio',
            tabela: 'camada_teste',
            formatos: {
                shapefile: { arquivo: 'escape.zip', key: '../escape.zip' },
                invalid: { arquivo: 'external.zip', key: 'https://example.com/external.zip' },
                unknown: { arquivo: 'unknown.csv', key: '01_Territorio/unknown.csv' }
            }
        }]
    }, 'https://dados.example.r2.dev/');

    assert.equal(catalog.categories[0].layers[0].formats.length, 0);
    assert.throws(function () {
        parser.parse({ camadas: {} }, 'https://dados.example.r2.dev/');
    }, /lista válida de camadas/);
    assert.throws(function () {
        parser.parse({
            camadas: [{ pasta: '01_Territorio', formatos: [] }]
        }, 'https://dados.example.r2.dev/');
    }, /estrutura inválida/);
});
