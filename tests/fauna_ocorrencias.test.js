'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const MAP_PAGE = path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'index.html');
const MAP_SCRIPT = path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'js', 'fauna-ocorrencias.js');
const MAP_INTERFACE = path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'js', 'fauna-mapa-interface.js');
const MAP_SEARCH = path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'js', 'fauna-buscas.js');
const MAP_STYLES = path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'css', 'fauna-ocorrencias.css');
const PHOTO_MANIFEST = path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'data', 'fotos-especies-curadas.js');

function readYearDetails(year) {
    const sourcePath = path.join(
        ROOT,
        'Ocorrencias de Fauna Registradas',
        'data',
        'fauna-detalhes-' + year + '.js'
    );
    const source = fs.readFileSync(sourcePath, 'utf8');
    const assignment = 'window.FaunaOccurrenceDetailsData[' + JSON.stringify(String(year)) + '] = ';
    return JSON.parse(source.slice(source.indexOf(assignment) + assignment.length).trim().replace(/;\s*$/, ''));
}

test('fauna occurrence map reuses the shared map UI and is available from the homepage', function () {
    const mapPage = fs.readFileSync(MAP_PAGE, 'utf8');
    const homepage = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const servicesPage = fs.readFileSync(path.join(ROOT, 'servicos.html'), 'utf8');

    assert.match(mapPage, /<body class="map-ui">/);
    assert.match(mapPage, /href="\.\.\/map-components\.css"/);
    assert.match(mapPage, /src="js\/fauna-ocorrencias\.js"/);
    assert.match(homepage, /Ocorrências de Fauna/);
    assert.match(homepage, /href="Ocorrencias%20de%20Fauna%20Registradas\/index\.html"/);
    assert.doesNotMatch(servicesPage, /Ocorrências de Fauna do PMP|href="Ocorrencias de Fauna Registradas\/index\.html"/);
});

test('fauna map uses the shared navigation and welcome modal patterns', function () {
    const mapPage = fs.readFileSync(MAP_PAGE, 'utf8');

    assert.match(mapPage, /href="\.\.\/nav\.css"/);
    assert.match(mapPage, /<nav class="nav-bar" aria-label="Navegação principal"><\/nav>/);
    assert.match(mapPage, /<script src="\.\.\/nav\.js" data-base="\.\."><\/script>/);
    assert.match(mapPage, /data-tab="info"[\s\S]*Informações/);
    assert.match(mapPage, /data-tab="ajuda"[\s\S]*Ajuda/);
    assert.match(mapPage, /data-tab="pesquisa"[\s\S]*Pesquisa/);
    assert.match(mapPage, /Mapa de Ocorrências de Fauna – PMP/);
    assert.match(mapPage, /src="\.\.\/apabf-r2-geodata\.js"/);
    assert.match(mapPage, /src="data\/fotos-especies-curadas\.js"/);
    assert.match(mapPage, /var json_OcorrnciasdeFaunaindividual_1 = \{type: 'FeatureCollection', features: \[\]\}/);
    assert.doesNotMatch(mapPage, /src="data\/ocorrencias-fauna-2015-2025\.js"/);
    assert.match(fs.readFileSync(MAP_INTERFACE, 'utf8'), /loadLayer\(\s*'ocorrencias_fauna_individual_2015_2025'/);
    assert.match(fs.readFileSync(MAP_INTERFACE, 'utf8'), /detailsYearFrom:\s*\['Data\/Hora', 'Data'\]/);
    assert.match(mapPage, /Não exibir novamente durante esta sessão/);
    assert.match(mapPage, /As fotografias apresentadas possuem finalidade ilustrativa/);
});

test('clusters use a smaller zoom-sensitive radius and retain spiderfy for overlapping points', function () {
    const mapPage = fs.readFileSync(MAP_PAGE, 'utf8');

    assert.match(mapPage, /maxClusterRadius:\s*function\s*\(zoom\)/);
    assert.match(mapPage, /radius:\s*5\.0/);
    assert.match(mapPage, /if \(zoom >= 16\) return 12/);
    assert.match(mapPage, /if \(zoom >= 13\) return 20/);
    assert.match(mapPage, /if \(zoom >= 10\) return 30/);
    assert.match(mapPage, /return 38/);
    assert.match(mapPage, /spiderfyOnMaxZoom:\s*true/);
    assert.match(mapPage, /zoomToBoundsOnClick:\s*true/);
    assert.match(mapPage, /chunkedLoading:\s*true/);
    assert.match(mapPage, /cluster_OcorrnciasdeFaunaindividual_1\.addLayers\([\s\S]*?layer_OcorrnciasdeFaunaindividual_1\.getLayers\(\)/);
    assert.doesNotMatch(mapPage, /disableClusteringAtZoom:\s*\d+/);
});

test('fauna map uses indexed viewport MVT tiles and only loads the full GeoJSON on request', function () {
    const mapPage = fs.readFileSync(MAP_PAGE, 'utf8');
    const interfaceScript = fs.readFileSync(MAP_INTERFACE, 'utf8');

    assert.match(interfaceScript, /getVectorTileSource\(/);
    assert.match(interfaceScript, /loadVectorTile\(/);
    assert.match(interfaceScript, /map\.on\('moveend', updateTileViewport\)/);
    assert.match(interfaceScript, /generation !== tileRequestGeneration/);
    assert.match(interfaceScript, /seenIds\.has\(identifier\)/);
    assert.match(interfaceScript, /clusterSummaryLayer\.addLayer\(makeClusterMarker\(feature\)\)/);
    assert.match(interfaceScript, /Carregar GeoJSON completo manualmente/);
    assert.match(mapPage, /features: \[\]/);
    assert.doesNotMatch(mapPage, /data\/ocorrencias-fauna-2015-2025\.js/);
    assert.match(mapPage, /filtros são aplicados ao conjunto completo de ocorrências/);
});

test('global filters load and cache every indexed detail tile without downloading the full GeoJSON', function () {
    const interfaceScript = fs.readFileSync(MAP_INTERFACE, 'utf8');

    assert.match(interfaceScript, /allDetailRecordsPromise/);
    assert.match(interfaceScript, /tileSource\.tileIndex\[String\(tileSource\.detailZoom\)\]/);
    assert.match(interfaceScript, /loadVectorTile\([\s\S]*?tileSource\.detailZoom/);
    assert.match(interfaceScript, /recordsById\.has\(identifier\)/);
    assert.match(interfaceScript, /recordsById\.size !== tileSource\.featureCount/);
    assert.match(interfaceScript, /Carregando todos os registros:/);
    assert.match(interfaceScript, /correspondem ao filtro em todo o conjunto/);
    assert.match(interfaceScript, /allDetailRecordsPromise = null/);
});

test('temporary filter layers are independent, controllable in the legend, and use occurrence popups', function () {
    const mapPage = fs.readFileSync(MAP_PAGE, 'utf8');
    const interfaceScript = fs.readFileSync(MAP_INTERFACE, 'utf8');
    const styles = fs.readFileSync(MAP_STYLES, 'utf8');

    assert.match(mapPage, /id="fauna-filter-add-layer"/);
    assert.match(interfaceScript, /setOverlayTree\(tree\)/);
    assert.match(interfaceScript, /data-filter-layer-remove/);
    assert.match(interfaceScript, /tempFilterLayers\.push\(entry\)/);
    assert.match(interfaceScript, /tempFilterLayers\.splice\(index, 1\)/);
    assert.match(interfaceScript, /FaunaOccurrences\.bindPopup\(feature, marker\)/);
    assert.match(interfaceScript, /filterMode \|\| tempFilterLayers\.length > 0/);
    assert.match(styles, /fauna-filter-point/);
    assert.match(styles, /fauna-filter-cluster/);
    assert.match(styles, /fauna-filter-layer-remove/);
});

test('filter controls use source fields and only update clusters when submitted', function () {
    const interfaceScript = fs.readFileSync(MAP_INTERFACE, 'utf8');

    [
        'Espécies - Espécie',
        'OFAI - Espécie do indivíduo',
        'Necropsia - Espécie do indivíduo',
        'Nome Popular',
        'Espécies - Classe',
        'Data/Hora',
        'Data',
        'Cidade',
        'Trecho',
        'Instituição executora',
        'Condição',
        'OFAI - Sexo',
        'Necropsia - Sexo',
        'Estágio de desenvolvimento',
        'OFAI - Estágio de desenvolvimento',
        'Espécie ameaçada'
    ].forEach(function (field) {
        assert.match(interfaceScript, new RegExp(field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    });

    assert.match(interfaceScript, /filterForm\.addEventListener\('submit'/);
    assert.match(interfaceScript, /cluster\.clearLayers\(\)/);
    assert.match(interfaceScript, /cluster\.addLayers/);
    assert.match(interfaceScript, /Nenhuma ocorrência corresponde à pesquisa/);
    assert.match(interfaceScript, /faunaSearch\.matches\(properties, filterFields\.species, filters\.species\)/);
    assert.match(interfaceScript, /faunaSearch\.matches\(properties, filterFields\.common, filters\.commonName\)/);
    assert.match(interfaceScript, /filterFields\.institution, filters\.institution/);
    assert.match(interfaceScript, /occurrenceDate < filters\.dateFrom/);
    assert.match(fs.readFileSync(MAP_SEARCH, 'utf8'), /event\.key === 'ArrowDown'/);
    assert.match(fs.readFileSync(MAP_SEARCH, 'utf8'), /event\.key === 'Enter'/);
    assert.match(fs.readFileSync(MAP_SEARCH, 'utf8'), /event\.key === 'ArrowUp'/);
    assert.match(fs.readFileSync(MAP_SEARCH, 'utf8'), /event\.key === 'Escape'/);
});

test('scientific and common-name autocomplete use the shared R2 source fields', function () {
    const mapPage = fs.readFileSync(MAP_PAGE, 'utf8');
    const interfaceScript = fs.readFileSync(MAP_INTERFACE, 'utf8');

    assert.match(mapPage, /role="combobox"/);
    assert.match(mapPage, /role="listbox"/);
    assert.match(mapPage, /Buscar por nome científico/);
    assert.match(mapPage, /Buscar por nome popular/);
    assert.match(mapPage, /fauna-common-name-suggestions/);
    assert.match(mapPage, /fauna-filter-institution/);
    assert.match(interfaceScript, /fields: filterFields\.species/);
    assert.match(interfaceScript, /fields: filterFields\.common/);
    assert.match(interfaceScript, /commonNameSearch\.clear\(\)/);
    assert.match(interfaceScript, /loadLayer\(\s*'ocorrencias_fauna_individual_2015_2025'/);
    assert.match(interfaceScript, /'Identificador da ocorrência'/);
    assert.match(interfaceScript, /'Espécies - Espécie'/);
    assert.match(interfaceScript, /'Nome Popular'/);
});

test('lazy detail partitions preserve every occurrence and original source attribute', function () {
    const detailIds = new Set();
    let detailCount = 0;

    for (let year = 2015; year <= 2025; year += 1) {
        const detail = readYearDetails(year);
        assert.ok(detail.fields.includes('Fotos'));
        assert.ok(detail.fields.includes('Nome Popular'));
        assert.ok(detail.fields.includes('Espécies - Espécie'));
        Object.keys(detail.records).forEach(function (id) {
            const values = detail.records[id];
            assert.equal(values.length, detail.fields.length);
            assert.ok(!detailIds.has(id), 'duplicate detail record: ' + id);
            detailIds.add(id);
            detailCount += 1;
        });
    }

    assert.equal(detailCount, 27476);
});

test('search suggestions and filters match only their own field and normalize accents and case', function () {
    const search = require(MAP_SEARCH);
    const records = [
        { properties: { scientific: 'Chelonia mydas', common: 'Tartaruga-verde' } },
        { properties: { scientific: 'chelONia MYDAS', common: 'Tartaruga-verde' } },
        { properties: { scientific: 'Spheniscus magellanicus', common: 'Pinguim-de-Magalhães' } }
    ];
    const scientific = search.buildSuggestions(records, ['scientific']);
    const popular = search.buildSuggestions(records, ['common']);

    assert.deepEqual(scientific.map(function (item) { return item.label; }), [
        'Chelonia mydas',
        'Spheniscus magellanicus'
    ]);
    assert.deepEqual(popular.map(function (item) { return item.label; }), [
        'Pinguim-de-Magalhães',
        'Tartaruga-verde'
    ]);
    assert.equal(search.matches(records[0].properties, ['scientific'], {
        query: 'tartaruga',
        selected: null
    }), false);
    assert.equal(search.matches(records[0].properties, ['common'], {
        query: 'chelonia',
        selected: null
    }), false);
    assert.equal(search.matches(records[2].properties, ['common'], {
        query: 'pinguim-de-magalhaes',
        selected: null
    }), true);
    assert.equal(search.matches(records[1].properties, ['scientific'], {
        query: 'Chelonia MYDAS',
        selected: 'chelonia mydas'
    }), true);
});

test('record modal uses a split desktop layout and stacks on small screens', function () {
    const helper = fs.readFileSync(MAP_SCRIPT, 'utf8');
    const styles = fs.readFileSync(MAP_STYLES, 'utf8');

    assert.match(helper, /fauna-record-modal__content/);
    assert.match(styles, /grid-template-columns:\s*minmax\(0, 1fr\)\s+minmax\(0, 1fr\)/);
    assert.match(styles, /@media \(max-width: 600px\)[\s\S]*?flex-direction:\s*column/);
    assert.match(styles, /fauna-record-table-wrapper[\s\S]*?overflow:\s*auto/);
});

test('iNaturalist lookups require research-grade live community identifications', function () {
    const helper = fs.readFileSync(MAP_SCRIPT, 'utf8');

    assert.match(helper, /photo_license:\s*'cc0,cc-by,cc-by-sa'/);
    assert.match(helper, /quality_grade:\s*'research'/);
    assert.match(helper, /identifications:\s*'most_agree'/);
    assert.match(helper, /term_id:\s*String\(lifeStatusTermId\)/);
    assert.match(helper, /term_value_id:\s*String\(aliveTermValueId\)/);
    assert.match(helper, /lifeStatusTermId = 17/);
    assert.match(helper, /aliveTermValueId = 18/);
    assert.match(helper, /identifications_most_agree === true/);
    assert.match(helper, /Number\(observation\.community_taxon_id\) === observedTaxonId/);
    assert.match(helper, /api\.inaturalist\.org\/v1\/taxa\/autocomplete/);
    assert.match(helper, /taxon_id:\s*String\(taxonId\)/);
    assert.match(helper, /candidate\.matched_term/);
    assert.match(helper, /thalasseus sandvicensis acuflavidus/i);
    assert.match(helper, /observation\.captive === false/);
    assert.match(helper, /statusAnnotations\.length > 0/);
    assert.match(helper, /controlled_value_id\) === aliveTermValueId/);
    assert.match(helper, /inaturalist-open-data\.s3\.amazonaws\.com/);
    assert.match(helper, /'cc-by-sa':[\s\S]*priority: 1/);
    assert.match(helper, /https:\/\/www\.inaturalist\.org\/observations\//);
    assert.match(helper, /attribution: \(observation\.user && \(observation\.user\.name \|\| observation\.user\.login\)\)/);
    assert.match(helper, /Crédito do fotógrafo\/observador:/);
    assert.match(helper, /Licença:/);
    assert.match(helper, /localStorage/);
    assert.match(helper, /pendingRequests/);
    assert.match(helper, /1100 - \(Date\.now\(\) - lastRequestAt\)/);
});

test('curated species photos include usable credits and hide unverified carcass or distant images', function () {
    const context = { window: {} };
    const manifestSource = fs.readFileSync(PHOTO_MANIFEST, 'utf8');
    const helper = fs.readFileSync(MAP_SCRIPT, 'utf8');
    vm.runInNewContext(manifestSource, context);

    const manifest = context.window.FaunaCuratedSpeciesPhotos;
    for (const species of ['lagenodelphis hosei', 'pachyptila belcheri', 'stenella clymene']) {
        assert.equal(manifest[species].photos.length, 1);
    }
    for (const species of ['kogia breviceps', 'kogia sima', 'steno bredanensis']) {
        assert.equal(manifest[species].noVerifiedPhoto, true);
        assert.ok(manifest[species].reason);
    }
    for (const entry of Object.values(manifest)) {
        for (const photo of entry.photos || []) {
            assert.match(photo.url, /^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\//);
            assert.match(photo.sourceUrl, /^https:\/\/www\.inaturalist\.org\/observations\//);
            assert.ok(photo.author);
            assert.ok(['cc0', 'cc-by', 'cc-by-sa'].includes(photo.license));
        }
    }
    assert.match(helper, /function curatedGallery\(species\)/);
    assert.match(helper, /var curated = curatedGallery\(species\)/);
    assert.match(helper, /var cachePrefix = 'apabf\.fauna\.photo\.v4:'/);
});

test('photo gallery prefers distinct observations and lazy-loads each selected image', function () {
    const helper = fs.readFileSync(MAP_SCRIPT, 'utf8');

    assert.match(helper, /distinctObservations\.slice\(0, 5\)/);
    assert.match(helper, /candidates\.push\(\{[\s\S]*?\}\);\s*return candidates;/);
    assert.match(helper, /gallery\.length > 1/);
    assert.match(helper, /fauna-gallery__arrow--previous/);
    assert.match(helper, /fauna-gallery__arrow--next/);
    assert.match(helper, /\(index \+ 1\) \+ ' de ' \+ gallery\.length/);
    assert.match(helper, /selectIndex\(0\)/);
    assert.match(helper, /image\.src = photo\.imageUrl/);
    assert.match(helper, /imageLink\.hidden = true/);
    assert.match(helper, /fauna-gallery__error/);
    assert.match(helper, /Fotografia ilustrativa indisponível para esta espécie\./);
    assert.match(helper, /Imagem ilustrativa da espécie – não corresponde necessariamente ao indivíduo registrado\./);
});

test('popup auto-pans around controls and recalculates after the asynchronous photo arrives', function () {
    const helper = fs.readFileSync(MAP_SCRIPT, 'utf8');
    const mapInterface = fs.readFileSync(MAP_INTERFACE, 'utf8');

    assert.match(helper, /autoPan:\s*true/);
    assert.match(helper, /maxWidth:\s*Math\.max\(160,\s*Math\.min\(360,\s*viewportWidth\s*-\s*110\)\)/);
    assert.match(helper, /autoPanPaddingTopLeft:\s*\[52,\s*64\]/);
    assert.match(helper, /autoPanPaddingBottomRight:\s*\[16,\s*112\]/);
    assert.match(helper, /function updatePopupLayout\(\)[\s\S]*?popup\.isOpen\(\)[\s\S]*?popup\.update\(\)/);
    assert.match(helper, /image\.addEventListener\('load'[\s\S]*?onPopupContentChange\(\)/);
    assert.match(helper, /renderGallery\(photoContainer,\s*species,\s*event\.popup\)/);
    assert.match(mapInterface, /var popupOccurrenceId = openOccurrenceId/);
    assert.match(mapInterface, /if \(popupLayer\)\s*\{\s*popupLayer\.openPopup\(\)/);
    assert.match(mapInterface, /if \(openOccurrenceId\)\s*\{\s*pendingTileRefresh = true/);
    assert.match(mapInterface, /if \(pendingTileRefresh && !refreshingTiles\)/);
});

test('SIMBA photos are occurrence-specific and require explicit consent before loading', function () {
    const helper = fs.readFileSync(MAP_SCRIPT, 'utf8');
    const manifest = fs.readFileSync(
        path.join(ROOT, 'Ocorrencias de Fauna Registradas', 'data', 'fotos-individuos-autorizadas.js'),
        'utf8'
    );
    const styles = fs.readFileSync(MAP_STYLES, 'utf8');

    assert.match(helper, /Identificador da ocorrência/);
    assert.match(helper, /Identificador do indivíduo/);
    assert.match(helper, /global\.FaunaOccurrencePhotos/);
    assert.match(helper, /entry\.authorized === true/);
    assert.match(helper, /String\(entry\.occurrenceId \|\| ''\) === occurrenceId/);
    assert.match(helper, /String\(entry\.individualId \|\| ''\) === individualId/);
    assert.match(helper, /Registro fotográfico do indivíduo – SIMBA/);
    assert.match(helper, /Algumas fotografias podem apresentar animais mortos, feridos, em decomposição ou submetidos a procedimentos de atendimento e análise\./);
    assert.match(helper, /'Ver fotografia'/);
    assert.match(helper, /'Visualizar fotografia'/);
    assert.match(helper, /'Cancelar'/);
    assert.match(helper, /confirmButton\.addEventListener\('click', function \(\) \{[\s\S]*?selectIndividualIndex\(0\);/);
    assert.match(helper, /'Ocultar fotografia'/);
    assert.match(helper, /Não foi possível carregar a fotografia do SIMBA/);
    assert.match(helper, /'Tentar novamente'/);
    assert.match(helper, /Fotografias ilustrativas da espécie – iNaturalist/);
    assert.match(helper, /Ampliar fotografia em uma nova guia/);
    assert.match(helper, /Origem da fotografia/);
    assert.match(manifest, /Object\.create\(null\)/);
    assert.match(manifest, /FaunaOccurrencePhotos/);
    assert.match(manifest, /Key by occurrence ID/);
    assert.doesNotMatch(manifest, /https?:\/\//);
    assert.match(styles, /fauna-individual-photos__confirmation\[hidden\]/);
    assert.match(styles, /fauna-individual-photos__viewer\[hidden\]/);
});

test('record details retain source attribute names and represent empty values', function () {
    const helper = fs.readFileSync(MAP_SCRIPT, 'utf8');

    assert.match(helper, /loadOccurrenceDetails/);
    assert.match(helper, /data\/fauna-detalhes-/);
    assert.match(helper, /Object\.keys\(properties\)\.forEach/);
    assert.match(helper, /if \(key === 'fid'\)/);
    assert.match(helper, /isEmpty\(properties\[key\]\) \? 'Não informado'/);
    assert.match(helper, /map-popup__table-wrapper fauna-record-table-wrapper/);
    assert.match(helper, /Ver mais informações/);
    assert.match(helper, /event\.key === 'Escape'/);
});
