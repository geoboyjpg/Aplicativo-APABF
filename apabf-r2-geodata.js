(function (global) {
    'use strict';

    var CATALOG_URL = 'https://pub-bd10d358eff54c518f29ff3af76f2d55.r2.dev/apabf-dados-geograficos/catalogo.json';
    var FILE_BASE_URL = new URL('.', CATALOG_URL).href;
    var catalogPromise = null;
    var layerPromises = new Map();
    var vectorTileSourcePromises = new Map();
    var vectorTilePromises = new Map();
    var DEFAULT_MVT_EXTENT = 4096;
    var supportedGeometryTypes = new Set([
        'Point',
        'MultiPoint',
        'LineString',
        'MultiLineString',
        'Polygon',
        'MultiPolygon',
        'GeometryCollection'
    ]);
    var supportedFolders = new Set([
        '01_territorio',
        '02_meio_fisico',
        '03_biodiversidade',
        '04_socioambiental',
        '05_gestao',
        '06_infraestrutura'
    ]);

    function fetchJson(url) {
        return global.fetch.call(global, url, { cache: 'default' }).then(function (response) {
            if (!response || !response.ok) {
                throw new Error('Servidor respondeu com HTTP '
                    + (response ? response.status : 'inválido') + '.');
            }
            return response.json();
        });
    }

    function getCatalog() {
        if (!catalogPromise) {
            catalogPromise = fetchJson(CATALOG_URL).then(function (catalog) {
                if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.camadas)) {
                    throw new Error('O catálogo não contém uma lista válida de camadas.');
                }
                return catalog;
            }).catch(function (error) {
                catalogPromise = null;
                throw error;
            });
        }
        return catalogPromise;
    }

    function isSupportedLayer(layer) {
        if (!layer || typeof layer !== 'object') {
            return false;
        }
        var folder = typeof layer.pasta === 'string' ? layer.pasta.split('/')[0] : '';
        var schema = typeof layer.esquema === 'string' ? layer.esquema : '';
        var normalizedFolder = folder.toLocaleLowerCase('pt-BR');
        var normalizedSchema = schema.toLocaleLowerCase('pt-BR');
        if (normalizedFolder === '07_licenciamento' || normalizedSchema === '07_licenciamento') {
            return false;
        }
        return supportedFolders.has(normalizedFolder) || supportedFolders.has(normalizedSchema);
    }

    function catalogLayerByIdentifier(catalog, identifier) {
        var normalizedIdentifier = identifier.trim().toLocaleLowerCase('pt-BR');
        var matches = catalog.camadas.filter(function (item) {
            if (!item || typeof item.esquema !== 'string' || typeof item.tabela !== 'string'
                || !isSupportedLayer(item)) {
                return false;
            }
            return item.tabela.toLocaleLowerCase('pt-BR') === normalizedIdentifier
                || (item.esquema + '.' + item.tabela).toLocaleLowerCase('pt-BR') === normalizedIdentifier;
        });
        if (!matches.length) {
            throw new Error('A camada "' + identifier + '" não consta no catálogo geográfico publicado.');
        }
        if (matches.length > 1) {
            throw new Error('O identificador "' + identifier + '" corresponde a mais de uma camada do catálogo.');
        }
        return matches[0];
    }

    function geoJsonKey(layer) {
        var formats = layer.formatos;
        if (!formats || typeof formats !== 'object' || Array.isArray(formats)) {
            throw new Error('A camada não contém formatos válidos no catálogo.');
        }
        var formatKey = Object.keys(formats).find(function (key) {
            return key.toLocaleLowerCase('pt-BR') === 'geojson';
        });
        var file = formatKey && formats[formatKey];
        if (!file || typeof file.key !== 'string' || !file.key.trim()) {
            throw new Error('A camada não possui um arquivo GeoJSON publicado.');
        }
        var segments = file.key.split('/');
        if (file.key.indexOf('\\') !== -1 || file.key.startsWith('/')
            || segments.some(function (segment) {
                return !segment || segment === '.' || segment === '..';
            })
            || segments[0].toLocaleLowerCase('pt-BR') === 'apabf-dados-geograficos') {
            throw new Error('A chave do GeoJSON no catálogo não é relativa às pastas do bucket.');
        }
        return segments.map(function (segment) {
            return encodeURIComponent(segment).replace(/[!'()*]/g, function (character) {
                return '%' + character.charCodeAt(0).toString(16).toUpperCase();
            });
        }).join('/');
    }

    function validatePosition(position) {
        if (!Array.isArray(position) || position.length < 2
            || !Number.isFinite(position[0]) || !Number.isFinite(position[1])
            || position[0] < -180 || position[0] > 180
            || position[1] < -90 || position[1] > 90) {
            throw new Error('O GeoJSON contém coordenadas inválidas ou fora de longitude/latitude.');
        }
        if (position.length > 2 && !Number.isFinite(position[2])) {
            throw new Error('O GeoJSON contém uma coordenada Z inválida.');
        }
    }

    function validateCoordinates(value) {
        if (!Array.isArray(value) || !value.length) {
            throw new Error('O GeoJSON contém coordenadas vazias ou inválidas.');
        }
        if (typeof value[0] === 'number') {
            validatePosition(value);
            return 1;
        }
        return value.reduce(function (count, child) {
            return count + validateCoordinates(child);
        }, 0);
    }

    function validateGeometry(geometry, options) {
        if (geometry === null) {
            return;
        }
        if (!geometry || typeof geometry !== 'object'
            || !supportedGeometryTypes.has(geometry.type)) {
            throw new Error('O GeoJSON contém um tipo de geometria incompatível.');
        }
        if (geometry.type === 'GeometryCollection') {
            if (!Array.isArray(geometry.geometries)) {
                throw new Error('O GeoJSON contém uma GeometryCollection inválida.');
            }
            geometry.geometries.forEach(function (item) {
                validateGeometry(item, options);
            });
            return;
        }
        if (options && options.allowEmptyGeometry === true
            && Array.isArray(geometry.coordinates) && geometry.coordinates.length === 0) {
            return;
        }
        if (!validateCoordinates(geometry.coordinates)) {
            throw new Error('O GeoJSON não contém coordenadas válidas.');
        }
    }

    function validateCollection(collection, options) {
        if (!collection || collection.type !== 'FeatureCollection'
            || !Array.isArray(collection.features) || !collection.features.length) {
            throw new Error('O arquivo não contém uma FeatureCollection com feições.');
        }
        collection.features.forEach(function (feature) {
            if (!feature || feature.type !== 'Feature'
                || !feature.properties || typeof feature.properties !== 'object'
                || Array.isArray(feature.properties)) {
                throw new Error('O GeoJSON contém uma feição sem atributos válidos.');
            }
            validateGeometry(feature.geometry, options);
        });
        return collection;
    }

    function normalizedPropertyName(value) {
        return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9]/g, '').toLocaleLowerCase('pt-BR');
    }

    function applyAliases(collection, options) {
        var aliases = options && options.aliases;
        if (Array.isArray(aliases)) {
            aliases = aliases.reduce(function (result, key) {
                result[key] = key;
                return result;
            }, {});
        }
        if (aliases && typeof aliases === 'object') {
            collection.features.forEach(function (feature) {
                Object.keys(aliases).forEach(function (target) {
                    if (Object.prototype.hasOwnProperty.call(feature.properties, target)) {
                        return;
                    }
                    var source = aliases[target];
                    if (Object.prototype.hasOwnProperty.call(feature.properties, source)) {
                        feature.properties[target] = feature.properties[source];
                        return;
                    }
                    var normalizedSource = normalizedPropertyName(source);
                    var matchedKey = Object.keys(feature.properties).find(function (key) {
                        return normalizedPropertyName(key) === normalizedSource;
                    });
                    if (matchedKey) {
                        feature.properties[target] = feature.properties[matchedKey];
                    }
                });
            });
        }

        if (options && options.detailsYearFrom) {
            var dateFields = Array.isArray(options.detailsYearFrom)
                ? options.detailsYearFrom
                : [options.detailsYearFrom];
            collection.features.forEach(function (feature) {
                for (var index = 0; index < dateFields.length; index += 1) {
                    var date = feature.properties[dateFields[index]];
                    var match = typeof date === 'string'
                        && date.match(/(?:^|\D)(20\d{2})(?:\D|$)/);
                    if (match) {
                        feature.properties.__detailsYear = match[1];
                        break;
                    }
                }
            });
        }
        return collection;
    }

    function loadCatalogLayer(layer, options) {
        var cacheKey = (layer.esquema + '.' + layer.tabela).toLocaleLowerCase('pt-BR');
        if (!layerPromises.has(cacheKey)) {
            var promise = Promise.resolve().then(function () {
                var url = new URL(geoJsonKey(layer), FILE_BASE_URL).href;
                return fetchJson(url);
            }).catch(function (error) {
                layerPromises.delete(cacheKey);
                throw error;
            });
            layerPromises.set(cacheKey, promise);
        }
        return layerPromises.get(cacheKey).then(function (collection) {
            validateCollection(collection, options || {});
            return applyAliases(collection, options || {});
        });
    }

    function getLayer(identifier) {
        if (typeof identifier !== 'string' || !identifier.trim()) {
            return Promise.reject(new Error('Informe o identificador da camada.'));
        }
        return getCatalog().then(function (catalog) {
            return catalogLayerByIdentifier(catalog, identifier);
        });
    }

    function listLayers() {
        return getCatalog().then(function (catalog) {
            return catalog.camadas.filter(function (layer) {
                return isSupportedLayer(layer) && layer.formatos
                    && Object.keys(layer.formatos).some(function (key) {
                        return key.toLocaleLowerCase('pt-BR') === 'geojson';
                    });
            });
        });
    }

    function loadLayer(identifier, options) {
        return getLayer(identifier).then(function (layer) {
            return loadCatalogLayer(layer, options);
        });
    }

    function encodeRelativeKey(key) {
        if (typeof key !== 'string' || !key.trim()) {
            throw new Error('O catálogo não contém uma chave de tile válida.');
        }
        var tokens = {
            '{z}': '__APABF_Z__',
            '{x}': '__APABF_X__',
            '{y}': '__APABF_Y__'
        };
        var templated = key;
        Object.keys(tokens).forEach(function (token) {
            templated = templated.split(token).join(tokens[token]);
        });
        var segments = templated.split('/');
        if (key.indexOf('\\') !== -1 || key.startsWith('/')
            || segments.some(function (segment) {
                return !segment || segment === '.' || segment === '..'
                    || /[{}]/.test(segment);
            })
            || segments[0].toLocaleLowerCase('pt-BR') === 'apabf-dados-geograficos') {
            throw new Error('A chave dos tiles não é relativa às pastas do bucket.');
        }
        var encoded = segments.map(function (segment) {
            return encodeURIComponent(segment).replace(/[!'()*]/g, function (character) {
                return '%' + character.charCodeAt(0).toString(16).toUpperCase();
            });
        }).join('/');
        return encoded
            .replace(tokens['{z}'], '{z}')
            .replace(tokens['{x}'], '{x}')
            .replace(tokens['{y}'], '{y}');
    }

    function getVectorTileSource(identifier) {
        if (typeof identifier !== 'string' || !identifier.trim()) {
            return Promise.reject(new Error('Informe o identificador da camada vetorial.'));
        }
        var sourceKey = identifier.trim().toLocaleLowerCase('pt-BR');
        if (!vectorTileSourcePromises.has(sourceKey)) {
            var sourcePromise = getLayer(identifier).then(function (layer) {
                var source = layer.visualizacao && layer.visualizacao.mvt;
                if (!source || typeof source !== 'object'
                    || !Array.isArray(source.bounds) || source.bounds.length !== 4
                    || !source.tile_index || typeof source.tile_index !== 'object'
                    || !source.filter_values || typeof source.filter_values !== 'object') {
                    throw new Error('A camada não possui tiles MVT publicados no catálogo.');
                }
                var minZoom = Number(source.min_zoom);
                var maxZoom = Number(source.max_zoom);
                var clusterMaxZoom = Number(source.cluster_max_zoom);
                var detailZoom = Number(source.detail_zoom);
                var extent = Number(source.extent);
                var featureCount = Number(source.feature_count);
                if (!Number.isInteger(minZoom) || !Number.isInteger(maxZoom)
                    || !Number.isInteger(clusterMaxZoom) || !Number.isInteger(detailZoom)
                    || !Number.isInteger(extent) || extent <= 0
                    || !Number.isInteger(featureCount) || featureCount < 1
                    || minZoom < 0 || maxZoom < minZoom
                    || clusterMaxZoom < minZoom || detailZoom > maxZoom) {
                    throw new Error('A configuração MVT contém zooms ou contagens inválidas.');
                }
                var tileTemplate = encodeRelativeKey(source.key);
                ['z', 'x', 'y'].forEach(function (token) {
                    if (tileTemplate.indexOf('{' + token + '}') === -1) {
                        throw new Error('O template MVT deve conter {z}, {x} e {y}.');
                    }
                });
                var tileIndex = Object.create(null);
                Object.keys(source.tile_index).forEach(function (zoom) {
                    var entries = source.tile_index[zoom];
                    var numericZoom = Number(zoom);
                    if (!Number.isInteger(numericZoom) || !Array.isArray(entries)) {
                        throw new Error('O índice MVT contém uma lista de tiles inválida.');
                    }
                    var maximum = Math.pow(2, numericZoom);
                    tileIndex[zoom] = new Set(entries.map(function (entry) {
                        if (typeof entry !== 'string' || !/^\d+\/\d+$/.test(entry)) {
                            throw new Error('O índice MVT contém uma coordenada de tile inválida.');
                        }
                        var coordinates = entry.split('/').map(Number);
                        if (coordinates.some(function (coordinate) {
                            return coordinate < 0 || coordinate >= maximum;
                        })) {
                            throw new Error('O índice MVT contém um tile fora do intervalo.');
                        }
                        return entry;
                    }));
                });
                var filterValues = Object.create(null);
                Object.keys(source.filter_values).forEach(function (group) {
                    if (!Array.isArray(source.filter_values[group])
                        || source.filter_values[group].some(function (value) {
                            return typeof value !== 'string';
                        })) {
                        throw new Error('O índice MVT contém opções de filtro inválidas.');
                    }
                    filterValues[group] = source.filter_values[group].slice();
                });
                if (source.bounds.some(function (coordinate) {
                    return !Number.isFinite(coordinate);
                })) {
                    throw new Error('A extensão geográfica dos tiles MVT é inválida.');
                }
                return {
                    layer: typeof source.layer === 'string' ? source.layer : '',
                    tileTemplate: tileTemplate,
                    minZoom: minZoom,
                    maxZoom: maxZoom,
                    clusterMaxZoom: clusterMaxZoom,
                    detailZoom: detailZoom,
                    extent: extent,
                    featureCount: featureCount,
                    bounds: source.bounds.slice(),
                    tileIndex: tileIndex,
                    filterValues: filterValues
                };
            }).catch(function (error) {
                vectorTileSourcePromises.delete(sourceKey);
                throw error;
            });
            vectorTileSourcePromises.set(sourceKey, sourcePromise);
        }
        return vectorTileSourcePromises.get(sourceKey);
    }

    function readMvtVarint(data, cursor) {
        var value = 0;
        var multiplier = 1;
        while (cursor.offset < data.length) {
            var byte = data[cursor.offset++];
            value += (byte & 0x7F) * multiplier;
            if (!Number.isSafeInteger(value)) {
                throw new Error('O tile MVT contém um inteiro fora do intervalo seguro.');
            }
            if ((byte & 0x80) === 0) {
                return value;
            }
            multiplier *= 128;
            if (!Number.isSafeInteger(multiplier)) {
                throw new Error('O tile MVT contém um varint inválido.');
            }
        }
        throw new Error('O tile MVT terminou durante a leitura de um varint.');
    }

    function readMvtBytes(data, cursor) {
        var length = readMvtVarint(data, cursor);
        var end = cursor.offset + length;
        if (end > data.length) {
            throw new Error('O tile MVT contém um campo truncado.');
        }
        var bytes = data.subarray(cursor.offset, end);
        cursor.offset = end;
        return bytes;
    }

    function skipMvtField(data, cursor, wireType) {
        if (wireType === 0) {
            readMvtVarint(data, cursor);
        } else if (wireType === 1) {
            cursor.offset += 8;
        } else if (wireType === 2) {
            readMvtBytes(data, cursor);
        } else if (wireType === 5) {
            cursor.offset += 4;
        } else {
            throw new Error('O tile MVT contém um tipo de campo protobuf inválido.');
        }
        if (cursor.offset > data.length) {
            throw new Error('O tile MVT contém um campo protobuf truncado.');
        }
    }

    function readPackedVarints(data) {
        var cursor = { offset: 0 };
        var values = [];
        while (cursor.offset < data.length) {
            values.push(readMvtVarint(data, cursor));
        }
        return values;
    }

    function decodeMvtValue(data) {
        var cursor = { offset: 0 };
        var decoder = new TextDecoder();
        while (cursor.offset < data.length) {
            var key = readMvtVarint(data, cursor);
            var field = Math.floor(key / 8);
            var wireType = key & 7;
            if (field === 1 && wireType === 2) {
                return decoder.decode(readMvtBytes(data, cursor));
            }
            if (field === 2 && wireType === 5) {
                if (cursor.offset + 4 > data.length) {
                    throw new Error('Valor float MVT truncado.');
                }
                var floatValue = new DataView(
                    data.buffer,
                    data.byteOffset + cursor.offset,
                    4
                ).getFloat32(0, true);
                cursor.offset += 4;
                return floatValue;
            }
            if (field === 3 && wireType === 1) {
                if (cursor.offset + 8 > data.length) {
                    throw new Error('Valor double MVT truncado.');
                }
                var doubleValue = new DataView(
                    data.buffer,
                    data.byteOffset + cursor.offset,
                    8
                ).getFloat64(0, true);
                cursor.offset += 8;
                return doubleValue;
            }
            if (field === 4 && wireType === 0) {
                return readMvtVarint(data, cursor);
            }
            if (field === 5 && wireType === 0) {
                return readMvtVarint(data, cursor);
            }
            if (field === 6 && wireType === 0) {
                var signedValue = readMvtVarint(data, cursor);
                return signedValue % 2 ? -(signedValue + 1) / 2 : signedValue / 2;
            }
            if (field === 7 && wireType === 0) {
                return readMvtVarint(data, cursor) !== 0;
            }
            skipMvtField(data, cursor, wireType);
        }
        throw new Error('O tile MVT contém um valor protobuf vazio.');
    }

    function decodeMvtFeature(data) {
        var cursor = { offset: 0 };
        var feature = { id: null, tags: [], type: 0, geometry: [] };
        while (cursor.offset < data.length) {
            var key = readMvtVarint(data, cursor);
            var field = Math.floor(key / 8);
            var wireType = key & 7;
            if (field === 1 && wireType === 0) {
                feature.id = readMvtVarint(data, cursor);
            } else if (field === 2 && wireType === 2) {
                feature.tags = readPackedVarints(readMvtBytes(data, cursor));
            } else if (field === 3 && wireType === 0) {
                feature.type = readMvtVarint(data, cursor);
            } else if (field === 4 && wireType === 2) {
                feature.geometry = readPackedVarints(readMvtBytes(data, cursor));
            } else {
                skipMvtField(data, cursor, wireType);
            }
        }
        return feature;
    }

    function decodeMvtLayer(data) {
        var cursor = { offset: 0 };
        var decoder = new TextDecoder();
        var layer = { name: '', keys: [], values: [], features: [], extent: DEFAULT_MVT_EXTENT };
        while (cursor.offset < data.length) {
            var key = readMvtVarint(data, cursor);
            var field = Math.floor(key / 8);
            var wireType = key & 7;
            if (field === 1 && wireType === 2) {
                layer.name = decoder.decode(readMvtBytes(data, cursor));
            } else if (field === 2 && wireType === 2) {
                layer.features.push(decodeMvtFeature(readMvtBytes(data, cursor)));
            } else if (field === 3 && wireType === 2) {
                layer.keys.push(decoder.decode(readMvtBytes(data, cursor)));
            } else if (field === 4 && wireType === 2) {
                layer.values.push(decodeMvtValue(readMvtBytes(data, cursor)));
            } else if (field === 5 && wireType === 0) {
                layer.extent = readMvtVarint(data, cursor);
            } else {
                skipMvtField(data, cursor, wireType);
            }
        }
        return layer;
    }

    function zigzagDecode(value) {
        return value % 2 ? -(value + 1) / 2 : value / 2;
    }

    function decodeMvtPointGeometry(commands) {
        var offset = 0;
        var coordinates = [];
        var x = 0;
        var y = 0;
        while (offset < commands.length) {
            var command = commands[offset++];
            var commandId = command & 7;
            var count = Math.floor(command / 8);
            if (commandId !== 1 || count < 1) {
                throw new Error('O tile MVT contém uma geometria de ponto inválida.');
            }
            for (var index = 0; index < count; index += 1) {
                if (offset + 1 >= commands.length) {
                    throw new Error('O tile MVT contém uma geometria de ponto truncada.');
                }
                x += zigzagDecode(commands[offset++]);
                y += zigzagDecode(commands[offset++]);
                coordinates.push([x, y]);
            }
        }
        return coordinates;
    }

    function decodeVectorTile(data, source, zoom, tileX, tileY) {
        var cursor = { offset: 0 };
        var layers = [];
        while (cursor.offset < data.length) {
            var key = readMvtVarint(data, cursor);
            var field = Math.floor(key / 8);
            var wireType = key & 7;
            if (field === 3 && wireType === 2) {
                layers.push(decodeMvtLayer(readMvtBytes(data, cursor)));
            } else {
                skipMvtField(data, cursor, wireType);
            }
        }
        var layer = layers.find(function (item) {
            return item.name === source.layer;
        });
        if (!layer) {
            throw new Error('O tile MVT não contém a camada "' + source.layer + '".');
        }
        if (!Number.isInteger(layer.extent) || layer.extent <= 0) {
            throw new Error('O tile MVT contém uma extensão inválida.');
        }

        var tileCount = Math.pow(2, zoom);
        return layer.features.map(function (feature) {
            if (feature.type !== 1 || feature.tags.length % 2 !== 0) {
                throw new Error('O tile MVT contém uma feição que não é um ponto válido.');
            }
            var properties = {};
            for (var index = 0; index < feature.tags.length; index += 2) {
                var name = layer.keys[feature.tags[index]];
                var value = layer.values[feature.tags[index + 1]];
                if (name === undefined || value === undefined) {
                    throw new Error('O tile MVT contém índices de atributos inválidos.');
                }
                properties[name] = value;
            }
            if (typeof properties.__null_fields === 'string') {
                var nullFields;
                try {
                    nullFields = JSON.parse(properties.__null_fields);
                } catch (error) {
                    throw new Error('O tile MVT contém uma lista de atributos nulos inválida.');
                }
                if (!Array.isArray(nullFields) || nullFields.some(function (field) {
                    return typeof field !== 'string';
                })) {
                    throw new Error('O tile MVT contém uma lista de atributos nulos inválida.');
                }
                nullFields.forEach(function (field) {
                    properties[field] = null;
                });
                delete properties.__null_fields;
            }
            var points = decodeMvtPointGeometry(feature.geometry);
            if (points.length !== 1) {
                throw new Error('O tile MVT contém uma feição com quantidade inválida de pontos.');
            }
            var longitude = ((tileX + points[0][0] / layer.extent) / tileCount) * 360 - 180;
            var mercatorY = (tileY + points[0][1] / layer.extent) / tileCount;
            var latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * mercatorY))) * 180 / Math.PI;
            return {
                type: 'Feature',
                id: feature.id,
                properties: properties,
                geometry: { type: 'Point', coordinates: [longitude, latitude] }
            };
        });
    }

    function loadVectorTile(identifier, zoom, tileX, tileY) {
        if (![zoom, tileX, tileY].every(Number.isInteger) || zoom < 0
            || tileX < 0 || tileY < 0) {
            return Promise.reject(new Error('As coordenadas do tile são inválidas.'));
        }
        return getVectorTileSource(identifier).then(function (source) {
            if (zoom < source.minZoom || zoom > source.maxZoom) {
                return [];
            }
            var index = source.tileIndex[String(zoom)];
            if (!index || !index.has(tileX + '/' + tileY)) {
                return [];
            }
            var cacheKey = identifier.toLocaleLowerCase('pt-BR') + ':' + zoom + '/' + tileX + '/' + tileY;
            if (!vectorTilePromises.has(cacheKey)) {
                var url = source.tileTemplate
                    .replace('{z}', String(zoom))
                    .replace('{x}', String(tileX))
                    .replace('{y}', String(tileY));
                var request = global.fetch.call(global, new URL(url, FILE_BASE_URL).href, {
                    cache: 'default'
                }).then(function (response) {
                    if (!response || !response.ok) {
                        throw new Error('Tile respondeu com HTTP '
                            + (response ? response.status : 'inválido') + '.');
                    }
                    return response.arrayBuffer();
                }).then(function (buffer) {
                    return decodeVectorTile(new Uint8Array(buffer), source, zoom, tileX, tileY);
                }).catch(function (error) {
                    vectorTilePromises.delete(cacheKey);
                    throw error;
                });
                vectorTilePromises.set(cacheKey, request);
            }
            return vectorTilePromises.get(cacheKey);
        });
    }

    function loadGeoJSON(schema, table, options) {
        if (typeof schema !== 'string' || !schema.trim()
            || typeof table !== 'string' || !table.trim()) {
            return Promise.reject(new Error('Informe o schema e a tabela da camada.'));
        }
        return loadLayer(schema.trim() + '.' + table.trim(), options);
    }

    function showMapStatus(map, label, message, isError) {
        var container = map.getContainer();
        var status = container.querySelector('.apabf-r2-map-status');
        if (!status) {
            status = document.createElement('p');
            status.className = 'apabf-r2-map-status';
            status.setAttribute('role', 'status');
            status.setAttribute('aria-live', 'polite');
            status.style.cssText = 'position:absolute;z-index:1000;top:10px;left:52px;max-width:min(360px,calc(100% - 72px));margin:0;padding:9px 12px;border:1px solid #82c9bc;border-radius:4px;background:#fff;color:#152325;font:14px/1.4 Arial,sans-serif;box-shadow:0 1px 5px rgba(0,0,0,.25)';
            container.appendChild(status);
        }
        status.textContent = label + ': ' + message;
        status.setAttribute('role', isError ? 'alert' : 'status');
        status.style.borderColor = isError ? '#a33' : '#82c9bc';
        return status;
    }

    function styleGeometryLayer(layer, geometry, feature, styleFunction) {
        if (!layer || !geometry) {
            return;
        }
        var childGeometries;
        if (geometry.type === 'GeometryCollection') {
            childGeometries = geometry.geometries || [];
        } else if (geometry.type === 'MultiPoint') {
            childGeometries = geometry.coordinates.map(function (coordinates) {
                return { type: 'Point', coordinates: coordinates };
            });
        }
        if (childGeometries && typeof layer.eachLayer === 'function') {
            var children = [];
            layer.eachLayer(function (child) {
                children.push(child);
            });
            childGeometries.forEach(function (childGeometry, index) {
                styleGeometryLayer(children[index], childGeometry, feature, styleFunction);
            });
            return;
        }
        if (typeof layer.setStyle === 'function') {
            var styledFeature = {
                type: 'Feature',
                properties: feature.properties,
                geometry: geometry
            };
            layer.setStyle(typeof styleFunction === 'function'
                ? styleFunction(styledFeature)
                : styleFunction);
        }
    }

    function styleGeometryCollections(leafletLayer) {
        var style = leafletLayer && leafletLayer.options && leafletLayer.options.style;
        if (!leafletLayer || typeof leafletLayer.eachLayer !== 'function' || !style) {
            return;
        }
        leafletLayer.eachLayer(function (featureLayer) {
            var feature = featureLayer.feature;
            if (feature && feature.geometry && feature.geometry.type === 'GeometryCollection') {
                styleGeometryLayer(featureLayer, feature.geometry, feature, style);
            }
        });
    }

    function loadIntoLayer(map, leafletLayer, identifier, label, options) {
        var status = showMapStatus(map, label, 'carregando dados publicados…', false);
        return loadLayer(identifier, options).then(function (collection) {
            leafletLayer.clearLayers();
            leafletLayer.addData(collection);
            styleGeometryCollections(leafletLayer);
            if (options && typeof options.afterLoad === 'function') {
                options.afterLoad(collection, leafletLayer);
            }
            if (!collection.features.length) {
                status.textContent = label + ': nenhuma feição disponível.';
            } else {
                status.remove();
            }
            return collection;
        }).catch(function (error) {
            leafletLayer.clearLayers();
            showMapStatus(map, label, 'não foi possível carregar os dados: ' + error.message, true);
            console.error('Falha ao carregar a camada "' + identifier + '" do catálogo R2.', error);
            throw error;
        });
    }

    global.APABFR2 = {
        catalogUrl: CATALOG_URL,
        fileBaseUrl: FILE_BASE_URL,
        getCatalog: getCatalog,
        getLayer: getLayer,
        listLayers: listLayers,
        loadLayer: loadLayer,
        getVectorTileSource: getVectorTileSource,
        loadVectorTile: loadVectorTile,
        loadGeoJSON: loadGeoJSON,
        loadIntoLayer: loadIntoLayer,
        showMapStatus: showMapStatus,
        styleGeometryCollections: styleGeometryCollections
    };
}(window));
