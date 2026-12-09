'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');

test('geographic data page lists catalog layers and loads them by identifier on demand', function () {
    const implementation = fs.readFileSync(path.join(ROOT, 'dados-geograficos.js'), 'utf8');
    const definitions = fs.readFileSync(path.join(ROOT, 'camadas-geograficas.js'), 'utf8');

    assert.match(implementation, /APABFR2\.getCatalog\(\)/);
    assert.match(implementation, /APABFR2\.listLayers\(\)/);
    assert.match(implementation, /DADOS_GEOGRAFICOS_CATALOGO\.parse/);
    assert.match(implementation, /mapLayer\.tabela/);
    assert.match(implementation, /mapLayer\.pasta/);
    assert.match(implementation, /APABFR2\.loadLayer\(state\.path\)/);
    assert.doesNotMatch(implementation, /fetch\(encodedPath\)/);
    assert.match(definitions, /zoneamento_apabf/);
    assert.doesNotMatch(definitions, /07_licenciamento/);
});

test('map generator exposes the R2 catalog and fetches searched layers when added', function () {
    const implementation = fs.readFileSync(path.join(ROOT, 'gerador-mapas.js'), 'utf8');
    const page = fs.readFileSync(path.join(ROOT, 'gerador-mapas.html'), 'utf8');

    assert.match(page, /src="apabf-r2-geodata\.js"/);
    assert.match(implementation, /APABFR2\.listLayers\(\)/);
    assert.match(page, /id="layer-search-results"/);
    assert.match(implementation, /function addCatalogLayer\(definition\)/);
    assert.match(implementation, /loadDefinition\(definition\)\.then/);
    assert.match(implementation, /APABFR2\.loadLayer\(definition\.table \|\| definition\.id\)/);
});

test('fishing legal instruments load the consolidated polygon and line layers from R2', function () {
    const pagePath = path.join(ROOT, 'Legislação Pesqueira', 'index.html');
    const page = fs.readFileSync(pagePath, 'utf8');
    const r2Data = fs.readFileSync(
        path.join(ROOT, 'Legislação Pesqueira', 'js', 'instrumentos-legais-r2.js'),
        'utf8'
    );
    const documentInterface = fs.readFileSync(
        path.join(ROOT, 'Legislação Pesqueira', 'js', 'instrumentos-interface.js'),
        'utf8'
    );

    assert.match(page, /src="\.\.\/apabf-r2-geodata\.js"/);
    assert.match(page, /src="js\/instrumentos-legais-r2\.js"/);
    assert.match(r2Data, /loadLayer\('instrumentos_legais_poligonos', \{ allowEmptyGeometry: true \}\)/);
    assert.match(r2Data, /loadLayer\('instrumentos_legais_linhas', \{ allowEmptyGeometry: true \}\)/);
    assert.match(r2Data, /Correspondência pendente de validação/);
    assert.match(r2Data, /extractGeometry\(feature\.geometry, dimension\)/);
    assert.match(r2Data, /allowEmptyGeometry: true/);
    assert.match(r2Data, /fid = '22'/);
    assert.match(page, /Geometria pendente de validação:/);
    assert.match(page, /RedesdeEmalhe_2_INInterministerialMPAMMAN12de20120\.png/);
    assert.match(documentInterface, /Lei Municipal Laguna nº 1998, de 18 de junho de 2018/);
    assert.match(documentInterface, /LEI ORDINÁRIA Nº\. 1\.998, DE 18 DE JUNHO DE 2018\.pdf/);
    assert.doesNotMatch(page, /src="data\/(?:Arrasto_5|OutrasArtesdePesca_4|ProteodeRecursosPesqueiros_3|RedesdeEmalhe_2|RedesdeEmalhe_6|ProteodeRecursosPesqueiros_7)\.js"/);
});

test('keeps a feature without geometry listed as pending and prevents map focusing', function () {
    const source = fs.readFileSync(
        path.join(ROOT, 'Legislação Pesqueira', 'js', 'instrumentos-legais.js'),
        'utf8'
    );
    const context = { window: { setTimeout: setTimeout } };
    vm.runInNewContext(source, context);

    const map = { removeLayer: function () {} };
    const layer = { eachLayer: function () {} };
    const leaflet = {
        layerGroup: function () {
            return { addLayer: function () {} };
        }
    };
    const pendingFeature = {
        type: 'Feature',
        properties: {
            fid: '20',
            'Instrumento Legal': 'Instrumento com geometria pendente',
            __geometryPending: true
        },
        geometry: null
    };
    const legalLayers = context.window.InstrumentosLegais.create(map, leaflet, [{
        key: 'pending-area',
        category: 'fishing',
        layer: layer,
        collection: { type: 'FeatureCollection', features: [pendingFeature] },
        legendImages: ['pending.png']
    }], [{ key: 'fishing', label: 'Pesca' }]);

    assert.equal(legalLayers.records.length, 1);
    assert.equal(legalLayers.records[0].pendingGeometry, true);
    assert.match(legalLayers.tree.children[0].children[0].label, /geometria pendente de validação/);
    assert.throws(
        function () { legalLayers.focusRecord(legalLayers.records[0]); },
        /pendente de validação/
    );
});

test('zoning and registered fauna no longer bundle their confirmed R2 datasets', function () {
    const zoningPage = fs.readFileSync(path.join(ROOT, 'Zoneamento APABF', 'index.html'), 'utf8');
    const faunaPage = fs.readFileSync(path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'index.html'), 'utf8');
    const faunaInterface = fs.readFileSync(
        path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'js', 'fauna-mapa-interface.js'),
        'utf8'
    );

    assert.match(zoningPage, /loadIntoLayer\([\s\S]*?'zoneamento_apabf'/);
    assert.doesNotMatch(zoningPage, /src="data\/ZoneamentoAPAdaBaleiaFranca_2\.js"/);
    assert.equal(fs.existsSync(path.join(ROOT, 'Zoneamento APABF', 'data', 'ZoneamentoAPAdaBaleiaFranca_2.js')), false);
    assert.match(faunaInterface, /loadLayer\(\s*'ocorrencias_fauna_individual_2015_2025'/);
    assert.doesNotMatch(faunaPage, /src="data\/ocorrencias-fauna-2015-2025\.js"/);
    assert.equal(fs.existsSync(path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'data', 'ocorrencias-fauna-2015-2025.js')), false);
});
