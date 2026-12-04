(function (global) {
    'use strict';

    var archiveRootName = 'Dados_Geograficos_APABF';
    var supportedFormats = new Set(['geojson', 'kml', 'geopackage', 'shapefile']);

    function safeLayerFolder(value) {
        var folder = String(value || '').normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9._ -]/g, ' ')
            .trim()
            .replace(/[\s.]+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^\.+|_+$/g, '');
        if (!folder || folder === '.' || folder === '..') {
            throw new Error('O nome de uma camada não pode ser usado como pasta do ZIP.');
        }
        return folder;
    }

    function safeFileName(value) {
        var name = String(value || '').replace(/\\/g, '/').split('/').pop()
            .replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
        if (!name || name === '.' || name === '..') {
            throw new Error('Um arquivo selecionado possui um nome inválido.');
        }
        return name;
    }

    function sameBytes(first, second) {
        if (first.length !== second.length) {
            return false;
        }
        for (var index = 0; index < first.length; index += 1) {
            if (first[index] !== second[index]) {
                return false;
            }
        }
        return true;
    }

    function toBytes(contents) {
        if (contents && typeof contents.arrayBuffer === 'function') {
            return contents.arrayBuffer().then(function (buffer) {
                return new Uint8Array(buffer);
            });
        }
        return Promise.resolve(new Uint8Array(contents));
    }

    function addFile(folder, writtenFiles, layerFolder, filename, contents) {
        var relativePath = layerFolder + '/' + safeFileName(filename);
        if (writtenFiles.has(relativePath)) {
            return Promise.all([
                toBytes(writtenFiles.get(relativePath)),
                toBytes(contents)
            ])
                .then(function (contentsList) {
                    if (sameBytes(contentsList[0], contentsList[1])) {
                        return;
                    }
                    throw new Error('O ZIP contém arquivos diferentes com o mesmo nome: ' + relativePath);
                });
        }
        writtenFiles.set(relativePath, contents);
        folder.file(relativePath, contents, { binary: true });
        return Promise.resolve();
    }

    function extractShapefile(zipLibrary, folder, writtenFiles, layerFolder, data) {
        var binaryType = typeof global.FileReader === 'function' ? 'blob' : 'uint8array';
        return zipLibrary.loadAsync(data).catch(function (error) {
            throw new Error('O pacote Shapefile não pôde ser aberto: ' + error.message);
        }).then(function (sourceArchive) {
            if (!sourceArchive || !sourceArchive.files) {
                throw new Error('O pacote Shapefile não contém uma lista de arquivos válida.');
            }
            var entries = Object.keys(sourceArchive.files).filter(function (path) {
                return !sourceArchive.files[path].dir;
            }).sort();
            if (!entries.length) {
                throw new Error('O pacote Shapefile não contém arquivos.');
            }
            var queue = Promise.resolve();
            entries.forEach(function (path) {
                var entry = sourceArchive.files[path];
                queue = queue.then(function () {
                    return entry.async(binaryType).then(function (contents) {
                        return addFile(folder, writtenFiles, layerFolder, path, contents);
                    });
                });
            });
            return queue;
        });
    }

    function createArchive(jobs, zipLibrary, onProgress) {
        if (!Array.isArray(jobs) || !jobs.length) {
            return Promise.reject(new Error('Selecione pelo menos um formato.'));
        }
        if (typeof zipLibrary !== 'function' || typeof zipLibrary.loadAsync !== 'function') {
            return Promise.reject(new Error('A biblioteca ZIP não carregou. Verifique a conexão e tente novamente.'));
        }

        var archive;
        var rootFolder;
        try {
            archive = new zipLibrary();
            rootFolder = archive.folder(archiveRootName);
        } catch (error) {
            return Promise.reject(error);
        }
        var writtenFiles = new Map();
        var queue = Promise.resolve();

        jobs.forEach(function (job) {
            queue = queue.then(function () {
                if (!job || !supportedFormats.has(job.format)
                    || typeof job.url !== 'string' || typeof job.filename !== 'string') {
                    throw new Error('Um dos formatos selecionados contém informações inválidas.');
                }
                var layerFolder = safeLayerFolder(job.layerFolder);
                if (typeof onProgress === 'function') {
                    onProgress(job, 'Baixando ' + job.filename + '…');
                }
                return global.fetch(job.url).then(function (response) {
                    if (!response || !response.ok) {
                        throw new Error('O servidor respondeu com HTTP '
                            + (response ? response.status : 'inválido') + ' ao baixar ' + job.filename + '.');
                    }
                    return response.blob();
                }).then(function (data) {
                    if (job.format === 'shapefile') {
                        return extractShapefile(zipLibrary, rootFolder, writtenFiles, layerFolder, data);
                    }
                    return addFile(rootFolder, writtenFiles, layerFolder, job.filename, data);
                }).then(function () {
                    if (typeof onProgress === 'function') {
                        onProgress(job, 'Adicionado ao ZIP: ' + job.filename);
                    }
                });
            });
        });

        return queue.then(function () {
            return archive.generateAsync({
                type: 'blob',
                streamFiles: true,
                compression: 'DEFLATE',
                compressionOptions: { level: 3 }
            });
        });
    }

    global.DADOS_GEOGRAFICOS_DOWNLOADS = {
        createArchive: createArchive
    };
}(window));
