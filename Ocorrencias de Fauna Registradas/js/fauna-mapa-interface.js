(function (global) {
    'use strict';

    var sessionWelcomeKey = 'apabf.fauna.welcome.dismissed';
    var filterFields = {
        species: [
            'Espécies - Espécie',
            'OFAI - Espécie do indivíduo',
            'Necropsia - Espécie do indivíduo'
        ],
        common: ['Nome Popular'],
        taxonomicClass: ['Espécies - Classe'],
        city: ['Cidade'],
        segment: ['Trecho'],
        institution: ['Instituição executora'],
        condition: ['Condição'],
        sex: ['OFAI - Sexo', 'Necropsia - Sexo'],
        developmentStage: ['Estágio de desenvolvimento', 'OFAI - Estágio de desenvolvimento'],
        threatened: ['Espécie ameaçada'],
        date: ['Data/Hora', 'Data']
    };
    var filterIndexFields = {
        species: 'Espécies - Espécie',
        common: 'Nome Popular',
        taxonomicClass: 'Espécies - Classe',
        city: 'Cidade',
        segment: 'Trecho',
        institution: 'Instituição executora',
        condition: 'Condição',
        sex: 'OFAI - Sexo',
        developmentStage: 'Estágio de desenvolvimento',
        threatened: 'Espécie ameaçada'
    };

    function recordsFromFilterIndex(filterValues) {
        var records = [];
        Object.keys(filterIndexFields).forEach(function (group) {
            var values = filterValues[group] || [];
            values.forEach(function (value) {
                var properties = {};
                properties[filterIndexFields[group]] = value;
                records.push({ properties: properties });
            });
        });
        return records;
    }

    function validateOccurrenceIds(collection) {
        var occurrenceIds = Object.create(null);
        collection.features.forEach(function (feature) {
            var occurrenceId = feature.properties['Identificador da ocorrência'];
            if (occurrenceId === null || occurrenceId === undefined || !String(occurrenceId).trim()) {
                throw new Error('Uma ocorrência publicada não possui identificador.');
            }
            var key = String(occurrenceId);
            if (occurrenceIds[key]) {
                throw new Error('O GeoJSON publicado contém identificadores de ocorrência duplicados.');
            }
            occurrenceIds[key] = true;
        });
    }

    function element(id) {
        var target = document.getElementById(id);
        if (!target) {
            throw new Error('Elemento necessário não encontrado: #' + id);
        }
        return target;
    }

    function valuesFor(properties, fields) {
        return fields.map(function (field) {
            var value = properties[field];
            return value === null || value === undefined ? '' : String(value).trim();
        }).filter(Boolean);
    }

    function dateKey(value) {
        var text = String(value || '').trim();
        var brazilian = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        var iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        var year;
        var month;
        var day;
        if (brazilian) {
            day = Number(brazilian[1]);
            month = Number(brazilian[2]);
            year = Number(brazilian[3]);
        } else if (iso) {
            year = Number(iso[1]);
            month = Number(iso[2]);
            day = Number(iso[3]);
        } else {
            return null;
        }
        var date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1
            || date.getUTCDate() !== day) {
            return null;
        }
        return year * 10000 + month * 100 + day;
    }

    function recordDate(properties) {
        var values = valuesFor(properties, filterFields.date);
        for (var index = 0; index < values.length; index += 1) {
            var parsed = dateKey(values[index]);
            if (parsed !== null) {
                return parsed;
            }
        }
        return null;
    }

    function initialize() {
        var map = global.map;
        var sourceLayer = global.layer_OcorrnciasdeFaunaindividual_1;
        var cluster = global.cluster_OcorrnciasdeFaunaindividual_1;
        var filterStatus = element('fauna-filter-status');

        if (!map || !sourceLayer || !cluster || !global.APABFR2) {
            throw new Error('O mapa ou a base de ocorrências não foi inicializado corretamente.');
        }

        function loadFullDataset() {
            filterStatus.replaceChildren();
            filterStatus.classList.remove('is-empty');
            filterStatus.textContent = 'Carregando a base GeoJSON completa do R2…';
            return global.APABFR2.loadLayer(
                'ocorrencias_fauna_individual_2015_2025',
                {
                    aliases: [
                        'Identificador da ocorrência',
                        'Identificador do indivíduo',
                        'Instituição executora',
                        'Cidade',
                        'Trecho',
                        'Data/Hora',
                        'Data',
                        'Ponto - Lat',
                        'Ponto - Long',
                        'Espécies - Classe',
                        'Espécies - Espécie',
                        'OFAI - Espécie do indivíduo',
                        'Necropsia - Espécie do indivíduo',
                        'Nome Popular',
                        'Condição',
                        'Condição final',
                        'Condição na finalização',
                        'OFAI - Sexo',
                        'Necropsia - Sexo',
                        'Estágio de desenvolvimento',
                        'OFAI - Estágio de desenvolvimento',
                        'Espécie ameaçada'
                    ],
                    detailsYearFrom: ['Data/Hora', 'Data']
                }
            ).then(function (collection) {
                validateOccurrenceIds(collection);
                global.json_OcorrnciasdeFaunaindividual_1 = collection;
                sourceLayer.clearLayers();
                sourceLayer.addData(collection);
                cluster.clearLayers();
                cluster.addLayers(sourceLayer.getLayers());
                initializeControls({
                    collection: collection,
                    filterRecords: collection.features.map(function (feature) {
                        return { properties: feature.properties };
                    })
                });
            }).catch(function (error) {
                filterStatus.classList.add('is-empty');
                filterStatus.textContent = 'Não foi possível carregar a base completa: ' + error.message;
                console.error('Falha ao carregar a base GeoJSON completa de ocorrências.', error);
            });
        }

        function showFullDatasetOption(reason) {
            filterStatus.replaceChildren();
            filterStatus.classList.add('is-empty');
            filterStatus.appendChild(document.createTextNode(
                'Tiles de ocorrências indisponíveis (' + reason + '). A visão geral está aguardando a publicação dos tiles MVT. '
            ));
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'map-ui-button map-ui-button--secondary';
            button.textContent = 'Carregar GeoJSON completo manualmente';
            button.addEventListener('click', function () {
                button.disabled = true;
                loadFullDataset();
            }, { once: true });
            filterStatus.appendChild(button);
        }

        global.APABFR2.getVectorTileSource(
            'ocorrencias_fauna_individual_2015_2025'
        ).then(function (tileSource) {
            initializeControls({
                tileSource: tileSource,
                filterRecords: recordsFromFilterIndex(tileSource.filterValues)
            });
        }).catch(function (error) {
            console.error('Tiles MVT de ocorrências indisponíveis.', error);
            showFullDatasetOption(error.message);
        });
    }

    function initializeControls(configuration) {
        var map = global.map;
        var sourceLayer = global.layer_OcorrnciasdeFaunaindividual_1;
        var cluster = global.cluster_OcorrnciasdeFaunaindividual_1;
        var collection = configuration.collection || global.json_OcorrnciasdeFaunaindividual_1;
        var tileSource = configuration.tileSource || null;
        var filterRecords = configuration.filterRecords;
        var faunaSearch = global.FaunaSearch;
        var sidebar = element('sidebar');
        var sidebarToggle = element('sidebarToggle');
        var sidebarClose = element('sidebarClose');
        var sidebarOverlay = element('sidebarOverlay');
        var welcome = element('popupInicial');
        var welcomeClose = element('popupInicialClose');
        var welcomeContinue = element('btnExplorarMapa');
        var welcomePreference = element('fauna-welcome-session');
        var filterForm = element('fauna-filter-form');
        var filterStatus = element('fauna-filter-status');
        var clearFiltersButton = element('fauna-filter-clear');
        var addFilterLayerButton = element('fauna-filter-add-layer');
        var openOccurrenceId = null;
        var pendingTileRefresh = false;
        var refreshingTiles = false;
        var refreshingPopupId = null;
        if (!Array.isArray(filterRecords) || !faunaSearch) {
            throw new Error('O mapa ou a base de ocorrências não foi inicializado corretamente.');
        }

        var renderedRecords = [];
        sourceLayer.eachLayer(function (featureLayer) {
            var feature = featureLayer.feature;
            if (!feature || !feature.properties) {
                throw new Error('Uma ocorrência não possui seus atributos originais.');
            }
            renderedRecords.push({
                layer: featureLayer,
                properties: feature.properties
            });
        });
        if (!tileSource && (!collection || renderedRecords.length !== collection.features.length)) {
            throw new Error('A quantidade de pontos do mapa diverge da base de ocorrências.');
        }

        function populateSelect(id, fields) {
            var select = element(id);
            var options = Object.create(null);
            filterRecords.forEach(function (record) {
                valuesFor(record.properties, fields).forEach(function (value) {
                    options[value] = true;
                });
            });
            Object.keys(options).sort(function (left, right) {
                return left.localeCompare(right, 'pt-BR', { sensitivity: 'base' });
            }).forEach(function (value) {
                var option = document.createElement('option');
                option.value = value;
                option.textContent = value;
                select.appendChild(option);
            });
        }

        populateSelect('fauna-filter-class', filterFields.taxonomicClass);
        populateSelect('fauna-filter-city', filterFields.city);
        populateSelect('fauna-filter-segment', filterFields.segment);
        populateSelect('fauna-filter-institution', filterFields.institution);
        populateSelect('fauna-filter-condition', filterFields.condition);
        populateSelect('fauna-filter-sex', filterFields.sex);
        populateSelect('fauna-filter-stage', filterFields.developmentStage);
        populateSelect('fauna-filter-threatened', filterFields.threatened);

        var speciesSearch = faunaSearch.createAutocomplete({
            input: element('fauna-filter-species'),
            clearButton: element('fauna-filter-species-clear'),
            list: element('fauna-species-suggestions'),
            records: filterRecords,
            fields: filterFields.species,
            emptyMessage: 'Nenhum nome científico encontrado.',
            idPrefix: 'fauna-species',
            onChange: applyFilters
        });
        var commonNameSearch = faunaSearch.createAutocomplete({
            input: element('fauna-filter-common-name'),
            clearButton: element('fauna-filter-common-name-clear'),
            list: element('fauna-common-name-suggestions'),
            records: filterRecords,
            fields: filterFields.common,
            emptyMessage: 'Nenhum nome popular encontrado.',
            idPrefix: 'fauna-common-name',
            onChange: applyFilters
        });

        function readFilters() {
            return {
                species: speciesSearch.getFilter(),
                commonName: commonNameSearch.getFilter(),
                taxonomicClass: element('fauna-filter-class').value,
                dateFrom: dateKey(element('fauna-filter-date-from').value),
                dateTo: dateKey(element('fauna-filter-date-to').value),
                city: element('fauna-filter-city').value,
                segment: element('fauna-filter-segment').value,
                institution: element('fauna-filter-institution').value,
                condition: element('fauna-filter-condition').value,
                sex: element('fauna-filter-sex').value,
                developmentStage: element('fauna-filter-stage').value,
                threatened: element('fauna-filter-threatened').value
            };
        }

        function matchesAny(properties, fields, selected) {
            if (!selected) {
                return true;
            }
            return valuesFor(properties, fields).some(function (value) {
                return normalize(value) === normalize(selected);
            });
        }

        function matchesRecord(properties, filters) {
            if (!faunaSearch.matches(properties, filterFields.species, filters.species)
                || !faunaSearch.matches(properties, filterFields.common, filters.commonName)) {
                return false;
            }
            if (!matchesAny(properties, filterFields.taxonomicClass, filters.taxonomicClass)
                || !matchesAny(properties, filterFields.city, filters.city)
                || !matchesAny(properties, filterFields.segment, filters.segment)
                || !matchesAny(properties, filterFields.institution, filters.institution)
                || !matchesAny(properties, filterFields.condition, filters.condition)
                || !matchesAny(properties, filterFields.sex, filters.sex)
                || !matchesAny(properties, filterFields.developmentStage, filters.developmentStage)
                || !matchesAny(properties, filterFields.threatened, filters.threatened)) {
                return false;
            }

            if (filters.dateFrom !== null || filters.dateTo !== null) {
                var occurrenceDate = recordDate(properties);
                if (occurrenceDate === null
                    || (filters.dateFrom !== null && occurrenceDate < filters.dateFrom)
                    || (filters.dateTo !== null && occurrenceDate > filters.dateTo)) {
                    return false;
                }
            }
            return true;
        }

        function formatCount(count) {
            return new Intl.NumberFormat('pt-BR').format(count);
        }

        function updateStatus(count) {
            filterStatus.classList.toggle('is-empty', count === 0);
            if (count === 0) {
                filterStatus.textContent = 'Nenhuma ocorrência corresponde à pesquisa (0 de '
                    + formatCount(renderedRecords.length) + ' pontos/ocorrências).';
                return;
            }
            filterStatus.textContent = formatCount(count)
                + (count === 1 ? ' ocorrência encontrada' : ' ocorrências encontradas')
                + ' — exibindo ' + formatCount(count) + ' pontos de '
                + formatCount(renderedRecords.length) + ' ocorrências.';
        }

        function updateMap(matchingRecords) {
            cluster.clearLayers();
            cluster.addLayers(matchingRecords.map(function (record) {
                return record.layer;
            }));
            updateStatus(matchingRecords.length);
        }

        function applyFilters() {
            var filters = readFilters();
            if (filters.dateFrom !== null && filters.dateTo !== null
                && filters.dateFrom > filters.dateTo) {
                filterApplyGeneration += 1;
                tileRequestGeneration += 1;
                addFilterLayerButton.disabled = true;
                if (currentFilterLayer) {
                    map.removeLayer(currentFilterLayer);
                    currentFilterLayer = null;
                }
                currentFilterRecords = [];
                currentFilterName = '';
                filterMode = false;
                updateBaseLayerVisibility();
                syncLayerTree();
                if (tileSource && tempFilterLayers.length === 0) {
                    updateTileViewport(true);
                }
                filterStatus.classList.add('is-empty');
                filterStatus.textContent = 'A data inicial deve ser anterior ou igual à data final.';
                return false;
            }
            if (tileSource) {
                applyGlobalFilters(filters);
                return true;
            }
            var matches = renderedRecords.filter(function (record) {
                return matchesRecord(record.properties, filters);
            });
            addFilterLayerButton.disabled = true;
            updateMap(matches);
            return true;
        }

        var clusterSummaryLayer = tileSource ? global.L.layerGroup().addTo(map) : null;
        var tileRequestGeneration = 0;
        var filterApplyGeneration = 0;
        var allDetailRecordsPromise = null;
        var filterLayerSequence = 0;
        var filterMode = false;
        var currentFilterLayer = null;
        var currentFilterRecords = [];
        var currentFilterName = '';
        var tempFilterLayers = [];
        var baseLayerWasVisible = map.hasLayer(cluster);
        var baseOccurrenceLayer = tileSource
            ? global.L.layerGroup([cluster, clusterSummaryLayer])
            : cluster;

        if (tileSource) {
            map.removeLayer(cluster);
            map.removeLayer(clusterSummaryLayer);
            baseOccurrenceLayer.addTo(map);
            baseLayerWasVisible = true;
        }

        function cloneLayerTree(nodes) {
            return (nodes || []).map(function (node) {
                var copy = {};
                Object.keys(node).forEach(function (key) {
                    if (key === 'children') {
                        copy.children = cloneLayerTree(node.children);
                    } else {
                        copy[key] = node[key] === cluster && tileSource
                            ? baseOccurrenceLayer
                            : node[key];
                    }
                });
                return copy;
            });
        }

        var baseLayerTree = cloneLayerTree(global.overlaysTree || []);

        function cloneTreeWithoutBase(nodes) {
            return (nodes || []).reduce(function (result, node) {
                if (node.layer === baseOccurrenceLayer) {
                    return result;
                }
                var copy = {};
                Object.keys(node).forEach(function (key) {
                    copy[key] = key === 'children'
                        ? cloneTreeWithoutBase(node.children)
                        : node[key];
                });
                result.push(copy);
                return result;
            }, []);
        }

        function escapeHtml(value) {
            return String(value).replace(/[&<>"']/g, function (character) {
                return {
                    '&': '&amp;',
                    '<': '&lt;',
                    '>': '&gt;',
                    '"': '&quot;',
                    "'": '&#39;'
                }[character];
            });
        }

        function syncLayerTree() {
            if (!global.lay || typeof global.lay.setOverlayTree !== 'function') {
                return;
            }
            var hasFilteredLayers = filterMode || tempFilterLayers.length > 0;
            var tree = hasFilteredLayers
                ? cloneTreeWithoutBase(baseLayerTree)
                : cloneLayerTree(baseLayerTree);
            if (filterMode && currentFilterLayer) {
                tree.push({
                    label: '<span class="fauna-filter-layer-swatch" style="background-color:#176b87"></span>'
                        + 'Resultado do filtro atual — ' + formatCount(currentFilterRecords.length)
                        + ' ocorrências',
                    layer: currentFilterLayer
                });
            }
            tempFilterLayers.forEach(function (entry) {
                tree.push({
                    label: '<span class="fauna-filter-layer-swatch" style="background-color:'
                        + entry.color + '"></span>' + escapeHtml(entry.label) + ' — '
                        + formatCount(entry.count) + ' ocorrências'
                        + '<button type="button" class="fauna-filter-layer-remove"'
                        + ' data-filter-layer-remove="' + entry.id + '"'
                        + ' aria-label="Remover ' + escapeHtml(entry.label) + '">×</button>',
                    layer: entry.layer
                });
            });
            global.lay.setOverlayTree(tree);
        }

        function updateBaseLayerVisibility() {
            if (filterMode || tempFilterLayers.length > 0) {
                map.removeLayer(baseOccurrenceLayer);
            } else if (baseLayerWasVisible) {
                baseOccurrenceLayer.addTo(map);
            }
        }

        function loadAllDetailRecords() {
            if (allDetailRecordsPromise) {
                return allDetailRecordsPromise;
            }
            var indexedTiles = tileSource.tileIndex[String(tileSource.detailZoom)];
            var tileCoordinates = Array.from(indexedTiles || []);
            if (!tileCoordinates.length) {
                return Promise.reject(new Error('O índice não contém tiles no zoom de detalhe.'));
            }
            var completedTiles = 0;
            filterStatus.classList.remove('is-empty');
            filterStatus.textContent = 'Carregando todos os registros: 0 de '
                + formatCount(tileCoordinates.length) + ' tiles individuais…';
            allDetailRecordsPromise = Promise.all(tileCoordinates.map(function (coordinate) {
                var parts = typeof coordinate === 'string'
                    ? coordinate.split('/')
                    : [coordinate.x, coordinate.y];
                var x = Number(parts[0]);
                var y = Number(parts[1]);
                if (!Number.isInteger(x) || !Number.isInteger(y)) {
                    return Promise.reject(new Error('O índice de tiles contém uma coordenada inválida.'));
                }
                return global.APABFR2.loadVectorTile(
                    'ocorrencias_fauna_individual_2015_2025',
                    tileSource.detailZoom,
                    x,
                    y
                ).then(function (features) {
                    completedTiles += 1;
                    filterStatus.textContent = 'Carregando todos os registros: '
                        + formatCount(completedTiles) + ' de '
                        + formatCount(tileCoordinates.length) + ' tiles individuais…';
                    return features;
                });
            })).then(function (tileFeatures) {
                var recordsById = new Map();
                tileFeatures.forEach(function (features) {
                    features.forEach(function (feature) {
                        if (!feature || !feature.properties || feature.properties.__cluster) {
                            return;
                        }
                        var identifier = String(
                            feature.properties['Identificador da ocorrência'] || ''
                        ).trim();
                        var coordinates = feature.geometry && feature.geometry.coordinates;
                        if (!identifier || !Array.isArray(coordinates)
                            || !Number.isFinite(Number(coordinates[0]))
                            || !Number.isFinite(Number(coordinates[1]))
                            || Number(coordinates[0]) < -180 || Number(coordinates[0]) > 180
                            || Number(coordinates[1]) < -90 || Number(coordinates[1]) > 90) {
                            throw new Error('Um tile de detalhe contém uma ocorrência ou coordenada inválida.');
                        }
                        if (!recordsById.has(identifier)) {
                            recordsById.set(identifier, feature);
                        }
                    });
                });
                if (recordsById.size !== tileSource.featureCount) {
                    throw new Error('Os tiles individuais forneceram '
                        + formatCount(recordsById.size) + ' de '
                        + formatCount(tileSource.featureCount) + ' ocorrências esperadas.');
                }
                return Array.from(recordsById.values());
            }).catch(function (error) {
                allDetailRecordsPromise = null;
                throw error;
            });
            return allDetailRecordsPromise;
        }

        function describeFilters(filters) {
            var labels = [];
            if (filters.species.query) {
                labels.push(filters.species.selected || element('fauna-filter-species').value.trim());
            }
            if (filters.commonName.query) {
                labels.push(filters.commonName.selected || element('fauna-filter-common-name').value.trim());
            }
            [
                ['fauna-filter-class', filters.taxonomicClass],
                ['fauna-filter-city', filters.city],
                ['fauna-filter-segment', filters.segment],
                ['fauna-filter-institution', filters.institution],
                ['fauna-filter-condition', filters.condition],
                ['fauna-filter-sex', filters.sex],
                ['fauna-filter-stage', filters.developmentStage],
                ['fauna-filter-threatened', filters.threatened]
            ].forEach(function (entry) {
                if (entry[1]) {
                    labels.push(entry[1]);
                }
            });
            var dateFrom = element('fauna-filter-date-from').value;
            var dateTo = element('fauna-filter-date-to').value;
            if (dateFrom || dateTo) {
                labels.push((dateFrom || 'início') + ' a ' + (dateTo || 'hoje'));
            }
            return labels.length ? labels.join(' · ') : 'Todos os registros';
        }

        function createFilterLayer(records, color, shouldContinue, onProgress) {
            var layer = new global.L.MarkerClusterGroup({
                showCoverageOnHover: false,
                chunkedLoading: true,
                chunkInterval: 200,
                chunkDelay: 50,
                maxClusterRadius: function (zoom) {
                    if (zoom >= 16) return 12;
                    if (zoom >= 13) return 20;
                    if (zoom >= 10) return 30;
                    return 38;
                },
                spiderfyOnMaxZoom: true,
                zoomToBoundsOnClick: true,
                spiderfyDistanceMultiplier: 2,
                iconCreateFunction: function (clusterMarker) {
                    return global.L.divIcon({
                        className: 'fauna-filter-cluster',
                        html: '<div style="background-color:' + color + '">'
                            + formatCount(clusterMarker.getChildCount()) + '</div>',
                        iconSize: [42, 42]
                    });
                }
            });
            layer.addTo(map);
            var ready = new Promise(function (resolve) {
                var index = 0;
                function addNextChunk() {
                    if (!shouldContinue()) {
                        map.removeLayer(layer);
                        resolve(false);
                        return;
                    }
                    var end = Math.min(index + 500, records.length);
                    var markers = [];
                    for (; index < end; index += 1) {
                        var feature = records[index];
                        var coordinates = feature.geometry.coordinates;
                        var marker = global.L.marker([coordinates[1], coordinates[0]], {
                            icon: global.L.divIcon({
                                className: 'fauna-filter-point',
                                html: '<span style="background-color:' + color + '"></span>',
                                iconSize: [18, 18],
                                iconAnchor: [9, 9]
                            }),
                            title: String(feature.properties['Identificador da ocorrência'] || '')
                        });
                        marker.feature = feature;
                        global.FaunaOccurrences.bindPopup(feature, marker);
                        markers.push(marker);
                    }
                    if (markers.length) {
                        layer.addLayers(markers);
                    }
                    onProgress(index, records.length);
                    if (index < records.length) {
                        global.setTimeout(addNextChunk, 0);
                    } else {
                        resolve(true);
                    }
                }
                addNextChunk();
            });
            return { layer: layer, ready: ready };
        }

        function nextFilterColor() {
            filterLayerSequence += 1;
            return 'hsl(' + Math.round((filterLayerSequence * 137.508) % 360)
                + ' 68% 38%)';
        }

        function applyGlobalFilters(filters) {
            var generation = ++filterApplyGeneration;
            tileRequestGeneration += 1;
            addFilterLayerButton.disabled = true;
            filterStatus.classList.remove('is-empty');
            filterStatus.textContent = 'Preparando o filtro para todo o conjunto…';
            if (currentFilterLayer) {
                map.removeLayer(currentFilterLayer);
                currentFilterLayer = null;
            }
            filterMode = true;
            updateBaseLayerVisibility();
            syncLayerTree();

            loadAllDetailRecords().then(function (records) {
                if (generation !== filterApplyGeneration) {
                    return null;
                }
                currentFilterRecords = records.filter(function (feature) {
                    return matchesRecord(feature.properties, filters);
                });
                currentFilterName = describeFilters(filters);
                var matchingCount = currentFilterRecords.length;
                var layerData = createFilterLayer(
                    currentFilterRecords,
                    '#176b87',
                    function () { return generation === filterApplyGeneration; },
                    function (rendered, total) {
                        filterStatus.textContent = 'Renderizando ' + formatCount(rendered)
                            + ' de ' + formatCount(total) + ' ocorrências do filtro…';
                    }
                );
                currentFilterLayer = layerData.layer;
                syncLayerTree();
                return layerData.ready.then(function (rendered) {
                    if (!rendered || generation !== filterApplyGeneration) {
                        return null;
                    }
                    filterStatus.classList.toggle('is-empty', matchingCount === 0);
                    filterStatus.textContent = matchingCount
                        ? formatCount(matchingCount) + ' de '
                            + formatCount(tileSource.featureCount)
                            + ' ocorrências correspondem ao filtro em todo o conjunto.'
                        : 'Nenhuma ocorrência corresponde ao filtro (0 de '
                            + formatCount(tileSource.featureCount) + ' no conjunto).';
                    addFilterLayerButton.disabled = matchingCount === 0;
                    syncLayerTree();
                    return true;
                });
            }).catch(function (error) {
                if (generation !== filterApplyGeneration) {
                    return;
                }
                filterMode = false;
                currentFilterLayer = null;
                currentFilterRecords = [];
                updateBaseLayerVisibility();
                syncLayerTree();
                updateTileViewport(true);
                filterStatus.classList.add('is-empty');
                filterStatus.textContent = 'Não foi possível aplicar o filtro global: ' + error.message;
                console.error('Falha ao carregar os tiles completos para o filtro global.', error);
            });
        }

        function addCurrentFilterLayer() {
            if (!filterMode || !currentFilterRecords.length) {
                return;
            }
            var generation = filterApplyGeneration;
            var entry = {
                id: 'fauna-filter-layer-' + (filterLayerSequence + 1),
                color: nextFilterColor(),
                label: 'Filtro: ' + currentFilterName,
                count: currentFilterRecords.length,
                layer: null
            };
            tempFilterLayers.push(entry);
            if (currentFilterLayer) {
                map.removeLayer(currentFilterLayer);
                currentFilterLayer = null;
            }
            filterMode = false;
            addFilterLayerButton.disabled = true;
            var layerData = createFilterLayer(
                currentFilterRecords,
                entry.color,
                function () { return tempFilterLayers.indexOf(entry) !== -1; },
                function () {}
            );
            entry.layer = layerData.layer;
            updateBaseLayerVisibility();
            syncLayerTree();
            filterStatus.classList.remove('is-empty');
            filterStatus.textContent = 'Camada "' + entry.label + '" adicionada com '
                + formatCount(entry.count) + ' ocorrências.';
            layerData.ready.then(function (rendered) {
                if (rendered && tempFilterLayers.indexOf(entry) !== -1
                    && generation === filterApplyGeneration) {
                    syncLayerTree();
                }
            });
        }

        function removeFilterLayer(id) {
            var index = tempFilterLayers.findIndex(function (entry) {
                return entry.id === id;
            });
            if (index < 0) {
                return;
            }
            map.removeLayer(tempFilterLayers[index].layer);
            tempFilterLayers.splice(index, 1);
            updateBaseLayerVisibility();
            syncLayerTree();
            if (!filterMode && tempFilterLayers.length === 0) {
                tileRequestGeneration += 1;
                updateTileViewport();
            }
        }

        if (global.lay && typeof global.lay.getContainer === 'function') {
            var layerControlContainer = global.lay.getContainer();
            if (layerControlContainer) {
                layerControlContainer.addEventListener('click', function (event) {
                    var target = event.target;
                    var removeButton = target && target.closest
                        ? target.closest('[data-filter-layer-remove]')
                        : null;
                    if (!removeButton) {
                        return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    removeFilterLayer(removeButton.getAttribute('data-filter-layer-remove'));
                }, true);
            }
        }
        syncLayerTree();

        function viewportTiles(zoom) {
            var bounds = map.getBounds();
            var northWest = map.project(bounds.getNorthWest(), zoom);
            var southEast = map.project(bounds.getSouthEast(), zoom);
            var maximumTile = Math.pow(2, zoom) - 1;
            var minimumX = Math.max(0, Math.floor(northWest.x / 256) - 1);
            var maximumX = Math.min(maximumTile, Math.floor(southEast.x / 256) + 1);
            var minimumY = Math.max(0, Math.floor(northWest.y / 256) - 1);
            var maximumY = Math.min(maximumTile, Math.floor(southEast.y / 256) + 1);
            var tiles = [];
            for (var x = minimumX; x <= maximumX; x += 1) {
                for (var y = minimumY; y <= maximumY; y += 1) {
                    tiles.push({ x: x, y: y });
                }
            }
            return tiles;
        }

        function makeClusterMarker(feature) {
            var properties = feature.properties;
            var count = Number(properties.cluster_count);
            if (!Number.isInteger(count) || count < 1) {
                throw new Error('Um agrupamento MVT contém uma contagem inválida.');
            }
            var size = count < 10 ? 'small' : count < 100 ? 'medium' : 'large';
            var icon = global.L.divIcon({
                className: 'marker-cluster marker-cluster-' + size,
                html: '<div><span>' + formatCount(count) + '</span></div>',
                iconSize: [40, 40]
            });
            var coordinates = feature.geometry.coordinates;
            var marker = global.L.marker([coordinates[1], coordinates[0]], {
                icon: icon,
                title: formatCount(count) + ' ocorrências agrupadas'
            });
            marker.on('click', function () {
                map.setView(marker.getLatLng(), Math.min(
                    map.getZoom() + 2,
                    tileSource.detailZoom
                ));
            });
            return marker;
        }

        function updateTileViewport(preserveStatus) {
            if (!tileSource || filterMode || tempFilterLayers.length > 0) {
                return;
            }
            if (openOccurrenceId) {
                pendingTileRefresh = true;
                return;
            }
            pendingTileRefresh = false;
            var generation = ++tileRequestGeneration;
            var mapZoom = Math.floor(map.getZoom());
            var isClusterZoom = mapZoom <= tileSource.clusterMaxZoom;
            var tileZoom = isClusterZoom
                ? Math.max(tileSource.minZoom, mapZoom)
                : tileSource.detailZoom;
            var requestedTiles = viewportTiles(tileZoom);
            if (!preserveStatus) {
                filterStatus.classList.remove('is-empty');
                filterStatus.textContent = isClusterZoom
                    ? 'Carregando os agrupamentos da área visível…'
                    : 'Carregando ocorrências da área visível…';
            }

            Promise.all(requestedTiles.map(function (tile) {
                return global.APABFR2.loadVectorTile(
                    'ocorrencias_fauna_individual_2015_2025',
                    tileZoom,
                    tile.x,
                    tile.y
                );
            })).then(function (tileFeatures) {
                if (generation !== tileRequestGeneration) {
                    return;
                }
                var features = tileFeatures.reduce(function (all, current) {
                    return all.concat(current);
                }, []);
                var visibleBounds = map.getBounds();
                var popupOccurrenceId = openOccurrenceId;
                refreshingTiles = true;
                refreshingPopupId = popupOccurrenceId;
                sourceLayer.clearLayers();
                cluster.clearLayers();
                clusterSummaryLayer.clearLayers();

                if (isClusterZoom) {
                    var clusterCount = 0;
                    features.forEach(function (feature) {
                        if (!feature.properties.__cluster
                            || !visibleBounds.contains([
                                feature.geometry.coordinates[1],
                                feature.geometry.coordinates[0]
                            ])) {
                            return;
                        }
                        clusterCount += Number(feature.properties.cluster_count);
                        clusterSummaryLayer.addLayer(makeClusterMarker(feature));
                    });
                    if (!preserveStatus) {
                        filterStatus.classList.remove('is-empty');
                        filterStatus.textContent = formatCount(clusterCount)
                            + ' ocorrências resumidas em '
                            + formatCount(clusterSummaryLayer.getLayers().length)
                            + ' agrupamentos na área visível. Aproxime para consultar os pontos individuais.';
                    }
                    refreshingPopupId = null;
                    refreshingTiles = false;
                    return;
                }

                var visibleFeatures = [];
                var seenIds = new Set();
                features.forEach(function (feature) {
                    if (feature.properties.__cluster
                        || !visibleBounds.contains([
                            feature.geometry.coordinates[1],
                            feature.geometry.coordinates[0]
                        ])) {
                        return;
                    }
                    var identifier = String(feature.properties['Identificador da ocorrência'] || '');
                    if (!identifier || seenIds.has(identifier)) {
                        return;
                    }
                    seenIds.add(identifier);
                    visibleFeatures.push(feature);
                });
                var visibleCollection = {
                    type: 'FeatureCollection',
                    features: visibleFeatures
                };
                global.json_OcorrnciasdeFaunaindividual_1 = visibleCollection;
                sourceLayer.addData(visibleCollection);
                renderedRecords = [];
                sourceLayer.eachLayer(function (featureLayer) {
                    var feature = featureLayer.feature;
                    if (!feature || !feature.properties) {
                        throw new Error('Uma ocorrência MVT não possui seus atributos originais.');
                    }
                    var occurrenceId = String(feature.properties['Identificador da ocorrência'] || '');
                    featureLayer.on('popupopen', function () {
                        openOccurrenceId = occurrenceId;
                    });
                    featureLayer.on('popupclose', function () {
                        if (openOccurrenceId === occurrenceId) {
                            if (refreshingTiles && refreshingPopupId === occurrenceId) {
                                return;
                            }
                            openOccurrenceId = null;
                            if (pendingTileRefresh && !refreshingTiles) {
                                updateTileViewport();
                            }
                        }
                    });
                    renderedRecords.push({
                        layer: featureLayer,
                        properties: feature.properties
                    });
                });
                cluster.clearLayers();
                cluster.addLayers(renderedRecords.map(function (record) {
                    return record.layer;
                }));
                if (!preserveStatus) {
                    filterStatus.classList.remove('is-empty');
                    filterStatus.textContent = formatCount(renderedRecords.length)
                        + ' ocorrências individuais carregadas na área visível.';
                }
                if (popupOccurrenceId) {
                    var popupLayer = sourceLayer.getLayers().find(function (featureLayer) {
                        return String(featureLayer.feature.properties['Identificador da ocorrência']) ===
                            popupOccurrenceId;
                    });
                    if (popupLayer) {
                        popupLayer.openPopup();
                    } else if (openOccurrenceId === popupOccurrenceId) {
                        openOccurrenceId = null;
                    }
                }
                refreshingPopupId = null;
                refreshingTiles = false;
                if (pendingTileRefresh && !openOccurrenceId) {
                    updateTileViewport();
                }
            }).catch(function (error) {
                if (generation !== tileRequestGeneration) {
                    return;
                }
                refreshingPopupId = null;
                refreshingTiles = false;
                sourceLayer.clearLayers();
                cluster.clearLayers();
                clusterSummaryLayer.clearLayers();
                filterStatus.classList.add('is-empty');
                filterStatus.textContent = 'Não foi possível carregar os tiles de ocorrências: ' + error.message;
                console.error('Falha ao carregar os tiles MVT da área visível.', error);
            });
        }

        function updateNavigationClearance() {
            var navigation = document.querySelector('.nav-bar');
            var viewportHeight = global.visualViewport
                ? global.visualViewport.height
                : global.innerHeight;
            var clearance = navigation
                ? Math.max(0, viewportHeight - navigation.getBoundingClientRect().top + 10)
                : 110;
            document.documentElement.style.setProperty('--fauna-nav-clearance', clearance + 'px');
            return clearance;
        }

        var overviewBounds = tileSource
            ? global.L.latLngBounds(
                [tileSource.bounds[1], tileSource.bounds[0]],
                [tileSource.bounds[3], tileSource.bounds[2]]
            )
            : sourceLayer.getBounds();
        function fitOverview() {
            if (overviewBounds.isValid()) {
                map.fitBounds(overviewBounds, {
                    paddingTopLeft: [36, 36],
                    paddingBottomRight: [36, updateNavigationClearance() + 24]
                });
            }
            map.invalidateSize();
        }

        function closeSidebar(restoreFocus) {
            sidebar.classList.remove('open');
            sidebarOverlay.classList.remove('active');
            sidebarOverlay.setAttribute('aria-hidden', 'true');
            sidebar.setAttribute('aria-hidden', 'true');
            sidebar.setAttribute('inert', '');
            sidebarToggle.setAttribute('aria-expanded', 'false');
            document.getElementById('map').style.filter = 'none';
            map.invalidateSize();
            if (restoreFocus) {
                sidebarToggle.focus();
            }
        }

        function openSidebar() {
            sidebar.classList.add('open');
            sidebar.removeAttribute('inert');
            sidebar.setAttribute('aria-hidden', 'false');
            sidebarOverlay.classList.add('active');
            sidebarOverlay.setAttribute('aria-hidden', 'false');
            sidebarToggle.setAttribute('aria-expanded', 'true');
            document.getElementById('map').style.filter = 'grayscale(25%) brightness(0.95)';
            map.invalidateSize();
            var activeTab = sidebar.querySelector('.tab-button.active');
            if (activeTab) {
                activeTab.focus();
            }
        }

        function closeWelcome() {
            if (welcomePreference.checked) {
                try {
                    global.sessionStorage.setItem(sessionWelcomeKey, 'true');
                } catch (error) {
                    console.warn('Não foi possível salvar a preferência de apresentação da janela inicial.', error);
                }
            }
            welcome.hidden = true;
            map.invalidateSize();
            sidebarToggle.focus();
        }

        sidebarToggle.addEventListener('click', function () {
            if (sidebar.classList.contains('open')) {
                closeSidebar(true);
            } else {
                openSidebar();
            }
        });
        sidebarClose.addEventListener('click', function () {
            closeSidebar(true);
        });
        sidebarOverlay.addEventListener('click', function () {
            closeSidebar(true);
        });

        sidebar.querySelectorAll('.tab-button').forEach(function (button) {
            button.addEventListener('click', function () {
                sidebar.querySelectorAll('.tab-button').forEach(function (tab) {
                    var active = tab === button;
                    tab.classList.toggle('active', active);
                    tab.setAttribute('aria-selected', active ? 'true' : 'false');
                });
                sidebar.querySelectorAll('.tab-content').forEach(function (content) {
                    var active = content.id === 'tab-' + button.dataset.tab;
                    content.classList.toggle('active', active);
                    content.hidden = !active;
                });
            });
        });

        filterForm.addEventListener('submit', function (event) {
            event.preventDefault();
            speciesSearch.hide();
            commonNameSearch.hide();
            applyFilters();
        });
        clearFiltersButton.addEventListener('click', function () {
            filterForm.reset();
            speciesSearch.clear();
            commonNameSearch.clear();
            filterApplyGeneration += 1;
            addFilterLayerButton.disabled = true;
            if (currentFilterLayer) {
                map.removeLayer(currentFilterLayer);
                currentFilterLayer = null;
            }
            currentFilterRecords = [];
            currentFilterName = '';
            filterMode = false;
            updateBaseLayerVisibility();
            syncLayerTree();
            fitOverview();
            if (tileSource) {
                updateTileViewport();
            } else {
                updateMap(renderedRecords);
            }
            if (tempFilterLayers.length > 0) {
                filterStatus.classList.remove('is-empty');
                filterStatus.textContent = 'Filtros limpos. '
                    + formatCount(tempFilterLayers.length)
                    + (tempFilterLayers.length === 1
                        ? ' camada salva continua no mapa.'
                        : ' camadas salvas continuam no mapa.');
            }
        });
        addFilterLayerButton.addEventListener('click', addCurrentFilterLayer);

        welcomeClose.addEventListener('click', closeWelcome);
        welcomeContinue.addEventListener('click', closeWelcome);
        welcome.addEventListener('click', function (event) {
            if (event.target === welcome) {
                closeWelcome();
            }
        });

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                if (sidebar.classList.contains('open')) {
                    closeSidebar(true);
                }
                if (!welcome.hidden) {
                    closeWelcome();
                }
            }
        });
        global.addEventListener('resize', function () {
            updateNavigationClearance();
            if (tileSource) {
                updateTileViewport();
            }
        });
        if (global.visualViewport) {
            global.visualViewport.addEventListener('resize', function () {
                updateNavigationClearance();
                if (tileSource) {
                    updateTileViewport();
                }
            });
        }

        updateNavigationClearance();
        if (tileSource) {
            map.on('moveend', updateTileViewport);
        } else {
            updateStatus(renderedRecords.length);
        }
        fitOverview();
        if (tileSource) {
            updateTileViewport();
        }
        try {
            if (global.sessionStorage.getItem(sessionWelcomeKey) === 'true') {
                welcome.hidden = true;
            }
        } catch (error) {
            console.warn('Não foi possível ler a preferência de apresentação da janela inicial.', error);
        }
        if (!welcome.hidden) {
            welcomeContinue.focus();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
}(window));
