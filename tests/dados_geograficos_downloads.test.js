'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');

function createHarness(assets, shapefiles) {
    const requests = [];
    const writtenFiles = new Map();

    class FakeFolder {
        constructor(archive, prefix) {
            this.archive = archive;
            this.prefix = prefix;
        }

        folder(name) {
            return new FakeFolder(this.archive, this.prefix + name + '/');
        }

        file(name, contents) {
            this.archive.files.set(this.prefix + name, contents);
            return this;
        }
    }

    class FakeZip {
        constructor() {
            this.files = writtenFiles;
        }

        folder(name) {
            return new FakeFolder(this, name + '/');
        }

        generateAsync(options) {
            return Promise.resolve({
                paths: Array.from(this.files.keys()),
                options: options
            });
        }

        static loadAsync(buffer) {
            return buffer.arrayBuffer().then(function (archiveBuffer) {
                const key = Buffer.from(archiveBuffer).toString();
                const sourceFiles = shapefiles.get(key);
                if (!sourceFiles) {
                    throw new Error('Invalid source archive');
                }
                const files = {};
                sourceFiles.forEach(function (entry) {
                    files[entry.name] = {
                        dir: Boolean(entry.dir),
                        async: function () {
                            return Promise.resolve(new Blob([entry.contents || '']));
                        }
                    };
                });
                return { files: files };
            });
        }
    }

    const context = {
        window: {
            fetch: function (url) {
                requests.push(url);
                if (!assets.has(url)) {
                    return Promise.resolve({ ok: false, status: 404 });
                }
                return Promise.resolve({
                    ok: true,
                    blob: function () {
                        return Promise.resolve(new Blob([assets.get(url)]));
                    }
                });
            }
        }
    };
    const source = fs.readFileSync(path.join(ROOT, 'dados-geograficos-downloads.js'), 'utf8');
    vm.runInNewContext(source, context);

    return {
        downloads: context.window.DADOS_GEOGRAFICOS_DOWNLOADS,
        FakeZip: FakeZip,
        files: writtenFiles,
        requests: requests
    };
}

test('creates one archive with selected formats and extracts all Shapefile components by layer', async function () {
    const assets = new Map([
        ['https://data.example/ilhas.zip', 'ilhas-shapefile-zip'],
        ['https://data.example/ilhas.geojson', 'ilhas-geojson'],
        ['https://data.example/sitios.zip', 'sitios-shapefile-zip']
    ]);
    const shapefiles = new Map([
        ['ilhas-shapefile-zip', [
            { name: 'Ilhas/Ilhas.shp', contents: 'shape' },
            { name: 'Ilhas/Ilhas.shx', contents: 'index' },
            { name: 'Ilhas/Ilhas.dbf', contents: 'attributes' },
            { name: 'Ilhas/Ilhas.prj', contents: 'projection' },
            { name: 'Ilhas/Ilhas.cpg', contents: 'encoding' },
            { name: 'Ilhas/ilhas.geojson', contents: 'ilhas-geojson' },
            { name: 'Ilhas/', dir: true }
        ]],
        ['sitios-shapefile-zip', [
            { name: 'Sitios_Arqueologicos.shp', contents: 'shape-2' },
            { name: 'Sitios_Arqueologicos.shx', contents: 'index-2' },
            { name: 'Sitios_Arqueologicos.dbf', contents: 'attributes-2' }
        ]]
    ]);
    const harness = createHarness(assets, shapefiles);

    const archive = await harness.downloads.createArchive([
        {
            url: 'https://data.example/ilhas.zip',
            filename: 'ilhas.zip',
            format: 'shapefile',
            layerFolder: 'Ilhas'
        },
        {
            url: 'https://data.example/ilhas.geojson',
            filename: 'ilhas.geojson',
            format: 'geojson',
            layerFolder: 'Ilhas'
        },
        {
            url: 'https://data.example/sitios.zip',
            filename: 'sitios.zip',
            format: 'shapefile',
            layerFolder: 'Sítios Arqueológicos'
        }
    ], harness.FakeZip);

    assert.deepEqual(archive.paths.sort(), [
        'Dados_Geograficos_APABF/Ilhas/Ilhas.shp',
        'Dados_Geograficos_APABF/Ilhas/Ilhas.shx',
        'Dados_Geograficos_APABF/Ilhas/Ilhas.dbf',
        'Dados_Geograficos_APABF/Ilhas/Ilhas.prj',
        'Dados_Geograficos_APABF/Ilhas/Ilhas.cpg',
        'Dados_Geograficos_APABF/Ilhas/ilhas.geojson',
        'Dados_Geograficos_APABF/Sitios_Arqueologicos/Sitios_Arqueologicos.shp',
        'Dados_Geograficos_APABF/Sitios_Arqueologicos/Sitios_Arqueologicos.shx',
        'Dados_Geograficos_APABF/Sitios_Arqueologicos/Sitios_Arqueologicos.dbf'
    ].sort());
    assert.equal(archive.options.type, 'blob');
    assert.equal(archive.options.streamFiles, true);
    assert.equal(archive.options.compression, 'DEFLATE');
    assert.equal(harness.requests.length, 3);
});

test('does not silently create a partial archive when a selected source fails', async function () {
    const harness = createHarness(new Map(), new Map());

    await assert.rejects(harness.downloads.createArchive([{
        url: 'https://data.example/missing.geojson',
        filename: 'missing.geojson',
        format: 'geojson',
        layerFolder: 'Camada'
    }], harness.FakeZip), /HTTP 404/);
    assert.equal(harness.files.size, 0);
});
