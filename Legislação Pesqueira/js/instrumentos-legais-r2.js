(function (global) {
    'use strict';

    // Crosswalk hashes are based on the normalized legacy legal name and description.
    var polygonRecords = {
        a15842e0: { collection: 'arrasto', fid: '1' },
        '03b5ab3e': { collection: 'arrasto', fid: '2' },
        '12ac84fc': { collection: 'arrasto', fid: '3' },
        '3c05241d': { collection: 'arrasto', fid: '4' },
        '4d2d4bf4': { collection: 'outras-artes', fid: '5' },
        '6a78a3e6': { collection: 'outras-artes', fid: '6' },
        '1a2e3750': { collection: 'outras-artes', fid: '7' },
        '3cc84553': { collection: 'outras-artes', fid: '8' },
        bee9f0dc: { collection: 'outras-artes', fid: '9' },
        '2d69f9f1': { collection: 'protecao-areas', fid: '10' },
        '5cd351e2': { collection: 'protecao-areas', fid: '11' },
        '3f2954ab': { collection: 'protecao-areas', fid: '12' },
        '9cb26760': { collection: 'protecao-areas', fid: '13' },
        '8c40d462': { collection: 'protecao-areas', fid: '14' },
        '9e8e847e': { collection: 'protecao-areas', fid: '15' },
        '88a3225e': { collection: 'protecao-areas', fid: '16' },
        '7f568a50': { collection: 'protecao-areas', fid: '17' },
        '53d3a93f': { collection: 'redes-areas', fid: '18' },
        '7572aebc': { collection: 'redes-areas', fid: '19' },
        '3b3f8b4f': { collection: 'redes-areas', fid: '20' },
        '3a81cbee': { collection: 'redes-areas', fid: '21' }
    };
    var lineRecords = {
        '7f568a50': { collection: 'protecao-linhas', fid: '1' },
        a6cdb85f: { collection: 'protecao-linhas', fid: '2' },
        '43d0dc76': { collection: 'redes-linhas', fid: '1' },
        fa9dbd73: { collection: 'redes-linhas', fid: '2' }
    };
    var expectedTypes = {
        arrasto: 'Arrasto',
        'outras-artes': 'Outras Artes de Pesca',
        'protecao-areas': 'Proteção de Recursos Pesqueiros',
        'redes-areas': 'Redes de Emalhe',
        'protecao-linhas': 'Proteção de Recursos Pesqueiros',
        'redes-linhas': 'Rede de Emalhe'
    };

    function normalize(value) {
        return String(value || '').normalize('NFD')
            .replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');
    }

    function identityHash(properties) {
        var identity = normalize(properties['Instrumento Legal']) + '\u0000' +
            normalize(properties['Descrição']);
        var hash = 0x811c9dc5;
        for (var index = 0; index < identity.length; index += 1) {
            hash ^= identity.charCodeAt(index);
            hash = Math.imul(hash, 0x01000193);
        }
        return ('00000000' + (hash >>> 0).toString(16)).slice(-8);
    }

    function extractGeometry(geometry, dimension) {
        var geometries = [];
        function visit(item) {
            if (!item) {
                return;
            }
            if (item.type === 'GeometryCollection') {
                item.geometries.forEach(visit);
            } else if (dimension === 'polygon'
                ? item.type === 'Polygon' || item.type === 'MultiPolygon'
                : item.type === 'LineString' || item.type === 'MultiLineString') {
                if (!Array.isArray(item.coordinates) || item.coordinates.length) {
                    geometries.push(item);
                }
            }
        }
        visit(geometry);
        if (!geometries.length) {
            if (geometry === null || (geometry && (
                (Array.isArray(geometry.coordinates) && geometry.coordinates.length === 0) ||
                (geometry.type === 'GeometryCollection' && geometry.geometries.length === 0)
            ))) {
                return null;
            }
            throw new Error('Uma feição do catálogo não contém geometria de ' + dimension + '.');
        }
        return geometries.length === 1
            ? geometries[0]
            : { type: 'GeometryCollection', geometries: geometries };
    }

    function emptyCollection(name) {
        return { type: 'FeatureCollection', name: name, features: [] };
    }

    function mapFeatures(source, records, dimension, isPolygon) {
        if (!source || source.type !== 'FeatureCollection' || !Array.isArray(source.features)) {
            throw new Error('A camada consolidada de ' + dimension + ' é inválida.');
        }
        var targetCollections = Object.keys(records).reduce(function (result, hash) {
            var key = records[hash].collection;
            if (result.indexOf(key) === -1) {
                result.push(key);
            }
            return result;
        }, []);
        if (isPolygon && targetCollections.indexOf('redes-areas') === -1) {
            targetCollections.push('redes-areas');
        }
        var output = targetCollections.reduce(function (result, key) {
            result[key] = emptyCollection(key);
            return result;
        }, {});
        var seen = Object.create(null);
        var addedMunicipalLaw = false;

        source.features.forEach(function (feature) {
            var sourceProperties = feature && feature.properties;
            if (!sourceProperties || typeof sourceProperties !== 'object') {
                throw new Error('Uma feição consolidada não contém atributos válidos.');
            }
            var properties = Object.assign({}, sourceProperties);
            // This published feature has its legal name and description in reversed fields.
            if (isPolygon && Number(properties.ID) === 20
                && normalize(properties['Instrumento Legal']) === normalize(
                    'Proíbe a pesca desembarcada na modalidade de emalhe fixo ou deriva no raio de 150 m ao redor das ilhas, lajes e costões rochosos do litoral.'
                )
                && normalize(properties['Descrição']) === normalize(
                    'Portaria Interministerial SG-PR/MMA Nº 24 de 15 de maio de 2018'
                )) {
                var name = properties['Instrumento Legal'];
                properties['Instrumento Legal'] = properties['Descrição'];
                properties['Descrição'] = name;
            }
            var hash = identityHash(properties);
            var match = records[hash];
            var collectionKey;
            var fid;
            var isMunicipalLaw = isPolygon
                && Number(properties.ID) === 22
                && normalize(properties['Instrumento Legal']) ===
                    normalize('Lei Municipal Laguna nº 1998, de 18 de junho de 2018');
            if (!match && isMunicipalLaw) {
                if (addedMunicipalLaw) {
                    throw new Error('A Lei Municipal de Laguna aparece duplicada na camada consolidada.');
                }
                addedMunicipalLaw = true;
                collectionKey = 'redes-areas';
                fid = '22';
            } else if (!match) {
                throw new Error('Correspondência pendente de validação para "' +
                    String(properties['Instrumento Legal'] || 'instrumento sem nome') + '".');
            } else {
                collectionKey = match.collection;
                fid = match.fid;
                if (seen[hash]) {
                    throw new Error('O catálogo contém uma feição duplicada para "' +
                        String(properties['Instrumento Legal']) + '".');
                }
                seen[hash] = true;
            }

            if (properties.Tipo !== expectedTypes[collectionKey]) {
                throw new Error('A tipologia não confere para "' +
                    String(properties['Instrumento Legal']) + '".');
            }
            var mappedProperties = Object.assign({}, properties, { fid: fid });
            var geometry = extractGeometry(feature.geometry, dimension);
            if (!geometry) {
                mappedProperties.__geometryPending = true;
            }
            if (collectionKey === 'protecao-linhas' && mappedProperties['Agrangência'] === undefined) {
                mappedProperties['Agrangência'] = mappedProperties['Abrangência'];
            }
            output[collectionKey].features.push(Object.assign({}, feature, {
                properties: mappedProperties,
                geometry: geometry
            }));
        });

        Object.keys(records).forEach(function (hash) {
            if (!seen[hash]) {
                throw new Error('Uma feição legal antiga não foi encontrada na camada consolidada.');
            }
        });
        if (isPolygon && !addedMunicipalLaw) {
            throw new Error('A nova Lei Municipal de Laguna não foi encontrada na camada consolidada.');
        }
        Object.keys(output).forEach(function (key) {
            output[key].features.sort(function (first, second) {
                return Number(first.properties.fid) - Number(second.properties.fid);
            });
        });
        return output;
    }

    function prepareCollections(polygons, lines) {
        var polygonCollections = mapFeatures(polygons, polygonRecords, 'polygon', true);
        var lineCollections = mapFeatures(lines, lineRecords, 'line', false);
        return Object.assign(polygonCollections, lineCollections);
    }

    function load() {
        if (!global.APABFR2 || typeof global.APABFR2.loadLayer !== 'function') {
            return Promise.reject(new Error('O carregador de dados geográficos R2 não está disponível.'));
        }
        return Promise.all([
            global.APABFR2.loadLayer('instrumentos_legais_poligonos', { allowEmptyGeometry: true }),
            global.APABFR2.loadLayer('instrumentos_legais_linhas', { allowEmptyGeometry: true })
        ]).then(function (layers) {
            return prepareCollections(layers[0], layers[1]);
        });
    }

    global.InstrumentosLegaisR2 = {
        load: load,
        prepareCollections: prepareCollections
    };
}(window));
