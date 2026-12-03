(function () {
    'use strict';

    var config = window.CAMADAS_GEOGRAFICAS;
    var palette = ['#12647a', '#2e8b57', '#e28b32', '#2589b5', '#9b5b3c', '#7857a5'];
    var layerStates = new Map();
    var map = L.map('geo-map', { zoomControl: false, minZoom: 5, maxZoom: 19 }).setView([-28.2, -48.8], 8);
    var legendList = document.getElementById('geo-legend-list');
    var legendEmpty = document.getElementById('geo-legend-empty');
    var layerList = document.getElementById('geo-layer-list');
    var catalogStatus = document.getElementById('geo-catalog-status');
    var layerSearch = document.getElementById('geo-layer-search');
    var layerNoResults = document.getElementById('geo-layer-no-results');
    var downloadDialog = document.getElementById('geo-download-dialog');
    var downloadOpenButton = document.getElementById('geo-download-open');
    var downloadCloseButton = document.getElementById('geo-download-close');
    var downloadCatalogStatus = document.getElementById('geo-download-catalog-status');
    var downloadCatalogMeta = document.getElementById('geo-download-catalog-meta');
    var downloadCategories = document.getElementById('geo-download-categories');
    var downloadSelectedButton = document.getElementById('geo-download-selected');
    var downloadStatus = document.getElementById('geo-download-status');
    var downloadBaseUrl = window.APABFR2.fileBaseUrl;

    map.createPane('pane_GoogleSatellite');
    map.getPane('pane_GoogleSatellite').style.zIndex = 200;
    L.tileLayer('https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
        pane: 'pane_GoogleSatellite',
        opacity: 1,
        attribution: '<a href="https://www.google.at/permissions/geoguidelines/attr-guide.html" target="_blank" rel="noopener noreferrer">Map data &copy; Google</a>',
        minZoom: 1,
        maxZoom: 18,
        minNativeZoom: 0,
        maxNativeZoom: 20
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);
    var locateControl = L.control.locate({ position: 'bottomleft', locateOptions: { maxZoom: 19 } }).addTo(map);
    var locateButton = locateControl.getContainer().querySelector('a');
    var locateLabel = document.createElement('span');
    locateLabel.className = 'leaflet-control-locate-label';
    locateLabel.textContent = 'Centralizar';
    locateButton.firstElementChild.remove();
    locateButton.setAttribute('aria-label', 'Centralizar');
    locateButton.title = 'Centralizar';
    locateButton.appendChild(locateLabel);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

    function setDownloadControlDisabled(control, disabled) {
        if (control.tagName === 'A') {
            if (disabled) {
                control.setAttribute('aria-disabled', 'true');
            } else {
                control.removeAttribute('aria-disabled');
            }
        } else {
            control.disabled = disabled;
        }
    }

    function describeValue(value) {
        if (value === null || value === undefined || value === '') {
            return '';
        }
        if (typeof value === 'object') {
            return JSON.stringify(value);
        }
        return String(value);
    }

    function createPopup(properties) {
        var container = document.createElement('div');
        var scrollArea = document.createElement('div');
        var table = document.createElement('table');
        scrollArea.className = 'geo-popup-scroll';
        table.className = 'geo-popup-table';
        var entries = properties && typeof properties === 'object' ? Object.entries(properties) : [];
        var availableEntries = entries.filter(function (entry) {
            return describeValue(entry[1]) !== '';
        });

        if (!availableEntries.length) {
            container.textContent = 'Esta feição não possui atributos disponíveis.';
            return container;
        }

        availableEntries.forEach(function (entry) {
            var row = document.createElement('tr');
            var key = document.createElement('th');
            var value = document.createElement('td');
            key.scope = 'row';
            key.textContent = entry[0];
            value.textContent = describeValue(entry[1]);
            row.appendChild(key);
            row.appendChild(value);
            table.appendChild(row);
        });

        scrollArea.appendChild(table);
        container.appendChild(scrollArea);
        return container;
    }

    function updateLegend() {
        var expandedFolders = new Set(Array.from(legendList.querySelectorAll('.geo-legend-group[open]'))
            .map(function (group) {
                return group.dataset.folder;
            }));
        legendList.replaceChildren();
        var activeStates = Array.from(layerStates.values()).filter(function (state) {
            return state.geoJsonLayer && map.hasLayer(state.geoJsonLayer);
        });
        legendEmpty.hidden = activeStates.length > 0;

        var categories = new Map();
        activeStates.forEach(function (state) {
            if (!categories.has(state.folder)) {
                categories.set(state.folder, {
                    folder: state.folder,
                    label: state.folderLabel,
                    states: []
                });
            }
            categories.get(state.folder).states.push(state);
        });

        categories.forEach(function (category) {
            var groupItem = document.createElement('li');
            var group = document.createElement('details');
            var heading = document.createElement('summary');
            var items = document.createElement('ul');
            group.className = 'geo-legend-group';
            group.dataset.folder = category.folder;
            group.open = expandedFolders.has(category.folder);
            heading.className = 'geo-legend-group-title';
            heading.textContent = category.label;
            items.className = 'geo-legend-group-items';

            category.states.forEach(function (state) {
                var item = document.createElement('li');
                var symbol = document.createElement('span');
                var label = document.createElement('span');
                symbol.className = 'geo-legend-symbol';
                symbol.style.setProperty('--legend-color', state.definition.color);
                symbol.setAttribute('aria-hidden', 'true');

                if (state.geometryType === 'line') {
                    symbol.classList.add('is-line');
                } else if (state.geometryType === 'point') {
                    symbol.classList.add('is-point');
                }

                label.textContent = state.definition.name;
                item.className = 'geo-legend-item';
                item.appendChild(symbol);
                item.appendChild(label);
                items.appendChild(item);
            });

            group.appendChild(heading);
            group.appendChild(items);
            groupItem.appendChild(group);
            legendList.appendChild(groupItem);
        });
    }

    function renderDownloadCatalog(catalog) {
        downloadCatalogMeta.replaceChildren();
        if (catalog.title) {
            var title = document.createElement('strong');
            title.textContent = catalog.title + ' · ';
            downloadCatalogMeta.appendChild(title);
        }
        downloadCatalogMeta.appendChild(document.createTextNode('Fonte oficial: ' + catalog.source));
        if (catalog.generatedAt) {
            var generatedAt = new Date(catalog.generatedAt);
            var updatedAt = Number.isNaN(generatedAt.getTime())
                ? catalog.generatedAt
                : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(generatedAt);
            downloadCatalogMeta.appendChild(document.createTextNode(' · Atualizado em: ' + updatedAt));
        }
        downloadCatalogMeta.hidden = false;
        downloadCategories.replaceChildren();
        downloadStatus.textContent = '';
        downloadSelectedButton.disabled = true;

        catalog.categories.forEach(function (category) {
            var section = document.createElement('details');
            var heading = document.createElement('summary');
            section.className = 'geo-download-category';
            heading.className = 'geo-download-category-title';
            heading.textContent = category.label;
            section.appendChild(heading);

            if (!category.layers.length) {
                var empty = document.createElement('p');
                empty.className = 'geo-download-category-empty';
                empty.textContent = 'Esta categoria não possui camadas publicadas.';
                section.appendChild(empty);
            }

            category.layers.forEach(function (layer) {
                var item = document.createElement('article');
                var title = document.createElement('h4');
                item.className = 'geo-download-layer';
                title.className = 'geo-download-layer-title';
                title.textContent = layer.name;
                item.appendChild(title);

                var layerStatus = document.createElement('p');
                layerStatus.className = 'geo-download-status';
                layerStatus.setAttribute('role', 'status');

                if (!layer.formats.length) {
                    var noFormats = document.createElement('p');
                    noFormats.className = 'geo-download-category-empty';
                    noFormats.textContent = 'Nenhum formato de download válido está disponível.';
                    item.appendChild(noFormats);
                } else {
                    var formats = document.createElement('fieldset');
                    var legend = document.createElement('legend');
                    formats.className = 'geo-download-formats';
                    legend.textContent = 'Formatos disponíveis';
                    formats.appendChild(legend);
                    layer.formats.forEach(function (format) {
                        var option = document.createElement('div');
                        var label = document.createElement('label');
                        var checkbox = document.createElement('input');
                        var formatName = document.createElement('span');
                        var link = document.createElement('a');
                        option.className = 'geo-download-format';
                        checkbox.type = 'checkbox';
                        checkbox.value = format.key;
                        checkbox.dataset.url = format.url;
                        checkbox.dataset.filename = format.filename;
                        checkbox.addEventListener('change', updateDownloadSelection);
                        label.className = 'geo-download-format-label';
                        label.appendChild(checkbox);
                        formatName.textContent = format.label;
                        label.appendChild(formatName);
                        link.setAttribute('aria-label', 'Baixar ' + format.label + ' da camada ' + layer.name);
                        link.className = 'geo-download-button';
                        link.href = format.url;
                        link.target = '_blank';
                        link.rel = 'noopener noreferrer';
                        link.textContent = 'Baixar';
                        link.addEventListener('click', function (event) {
                            event.preventDefault();
                            if (link.getAttribute('aria-disabled') === 'true') {
                                return;
                            }
                            downloadFilesSequentially([{
                                url: format.url,
                                filename: format.filename,
                                status: layerStatus
                            }], link, layerStatus);
                        });
                        option.appendChild(label);
                        option.appendChild(link);
                        formats.appendChild(option);
                    });
                    item.appendChild(formats);
                }
                var layerButton = document.createElement('button');
                layerButton.className = 'geo-download-button';
                layerButton.type = 'button';
                layerButton.textContent = 'Baixar seleção da camada';
                layerButton.disabled = !layer.formats.length;
                layerButton.addEventListener('click', function () {
                    var jobs = Array.from(item.querySelectorAll('.geo-download-format input:checked')).map(function (input) {
                        return {
                            url: input.dataset.url,
                            filename: input.dataset.filename,
                            status: layerStatus
                        };
                    });
                    downloadFilesSequentially(jobs, layerButton, layerStatus);
                });
                item.appendChild(layerButton);
                item.appendChild(layerStatus);
                section.appendChild(item);
            });
            downloadCategories.appendChild(section);
        });
        updateDownloadSelection();
    }

    function updateDownloadSelection() {
        downloadSelectedButton.disabled = !downloadCategories.querySelector('.geo-download-format input:checked');
    }

    function downloadFilesSequentially(jobs, button, status) {
        if (!jobs.length) {
            status.textContent = 'Selecione pelo menos um formato.';
            return;
        }

        setDownloadControlDisabled(button, true);
        status.textContent = 'Preparando os downloads selecionados…';
        var failures = 0;
        var queue = Promise.resolve();

        jobs.forEach(function (job, index) {
            queue = queue.then(function () {
                job.status.textContent = 'Preparando download…';
                return fetch(job.url)
                    .then(function (response) {
                        if (!response.ok) {
                            throw new Error('O servidor respondeu com HTTP ' + response.status + '.');
                        }
                        return response.blob();
                    })
                    .then(function (file) {
                        var objectUrl = URL.createObjectURL(file);
                        var link = document.createElement('a');
                        link.href = objectUrl;
                        link.download = job.filename;
                        document.body.appendChild(link);
                        link.click();
                        link.remove();
                        window.setTimeout(function () {
                            URL.revokeObjectURL(objectUrl);
                        }, 1000);
                        job.status.textContent = 'Download iniciado: ' + job.filename;
                    })
                    .catch(function (error) {
                        failures += 1;
                        console.error('Não foi possível baixar ' + job.filename + ':', error);
                        job.status.textContent = 'Falha no download: ' + error.message;
                    })
                    .then(function () {
                        if (index < jobs.length - 1) {
                            return new Promise(function (resolve) {
                                window.setTimeout(resolve, 500);
                            });
                        }
                    });
            });
        });

        queue.finally(function () {
            setDownloadControlDisabled(button, false);
            status.textContent = failures
                ? 'Downloads concluídos com ' + failures + (failures === 1 ? ' falha.' : ' falhas.')
                : 'Downloads selecionados iniciados.';
            updateDownloadSelection();
        });
    }

    function loadDownloadCatalog() {
        downloadCatalogStatus.removeAttribute('role');
        downloadCatalogStatus.setAttribute('role', 'status');
        downloadCatalogStatus.setAttribute('aria-live', 'polite');
        downloadCatalogStatus.replaceChildren();
        var spinner = document.createElement('span');
        spinner.className = 'geo-catalog-spinner';
        spinner.setAttribute('aria-hidden', 'true');
        downloadCatalogStatus.appendChild(spinner);
        downloadCatalogStatus.appendChild(document.createTextNode('Consultando catálogo de dados…'));
        downloadCatalogStatus.hidden = false;
        downloadCatalogStatus.classList.remove('is-error');
        downloadCatalogMeta.hidden = true;
        downloadCategories.replaceChildren();

        window.APABFR2.getCatalog()
            .then(function (data) {
                var catalog = window.DADOS_GEOGRAFICOS_CATALOGO.parse(data, downloadBaseUrl);
                renderDownloadCatalog(catalog);
                downloadCatalogStatus.hidden = true;
            })
            .catch(function (error) {
                console.error('Não foi possível carregar o catálogo de dados geográficos:', error);
                downloadCatalogStatus.replaceChildren();
                downloadCatalogStatus.textContent = 'Não foi possível carregar o catálogo de dados. Verifique a conexão, a disponibilidade do catálogo e a configuração de acesso público.';
                downloadCatalogStatus.appendChild(document.createTextNode(' (' + error.message + ')'));
                downloadCatalogStatus.setAttribute('role', 'alert');
                downloadCatalogStatus.classList.add('is-error');
                downloadCatalogStatus.hidden = false;
                downloadCatalogMeta.hidden = true;
                downloadCategories.replaceChildren();
            });
    }

    function layerStyle(state, isPoint) {
        if (isPoint) {
            return {
                color: '#ffffff',
                fillColor: state.definition.color,
                weight: 1.5,
                opacity: 0.9,
                fillOpacity: 0.9
            };
        }
        return {
            color: state.definition.color,
            fillColor: state.definition.color,
            weight: 2,
            opacity: 0.9,
            fillOpacity: 0.2
        };
    }

    function applyLayerColor(layer, state) {
        if (layer instanceof L.CircleMarker) {
            layer.setStyle(layerStyle(state, true));
        } else if (layer instanceof L.Path) {
            layer.setStyle(layerStyle(state, false));
        } else if (typeof layer.eachLayer === 'function') {
            layer.eachLayer(function (childLayer) {
                applyLayerColor(childLayer, state);
            });
        }
    }

    function updateLayerColor(state, color) {
        state.definition.color = color;
        if (state.geoJsonLayer) {
            state.geoJsonLayer.eachLayer(function (layer) {
                applyLayerColor(layer, state);
            });
        }
        updateLegend();
    }

    function geometryKind(geojson) {
        var features = geojson.type === 'FeatureCollection'
            ? geojson.features
            : [geojson.type === 'Feature' ? geojson : { geometry: geojson }];
        var types = features.map(function (feature) {
            return feature && feature.geometry ? feature.geometry.type : '';
        });

        if (types.some(function (type) { return /Point/.test(type); })) {
            return 'point';
        }
        if (types.some(function (type) { return /LineString/.test(type); })) {
            return 'line';
        }
        return 'polygon';
    }

    function createLayer(state, geojson) {
        if (!geojson || ['FeatureCollection', 'Feature', 'Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection'].indexOf(geojson.type) === -1) {
            throw new Error('O arquivo não contém um GeoJSON válido.');
        }

        state.geometryType = geometryKind(geojson);
        var layer = L.geoJSON(geojson, {
            style: function () {
                return layerStyle(state, false);
            },
            pointToLayer: function (feature, latlng) {
                var style = layerStyle(state, true);
                style.radius = 6;
                return L.circleMarker(latlng, style);
            },
            onEachFeature: function (feature, layer) {
                var maxWidth = Math.max(180, Math.min(window.innerWidth - 40, map.getSize().x - 56, 520));
                layer.bindPopup(createPopup(feature.properties), {
                    minWidth: Math.min(180, maxWidth),
                    maxWidth: maxWidth,
                    maxHeight: Math.max(180, Math.min(window.innerHeight - 120, map.getSize().y - 32, 420)),
                    autoPanPadding: [16, 16],
                    keepInView: true
                });
            }
        });
        window.APABFR2.styleGeometryCollections(layer);
        return layer;
    }

    function setLayerStatus(state, message, isError) {
        state.status.textContent = message;
        state.status.hidden = !isError;
        state.status.setAttribute('aria-live', 'polite');
        state.status.classList.toggle('is-error', Boolean(isError));
    }

    function loadLayer(state) {
        if (state.loadPromise) {
            return state.loadPromise;
        }

        setLayerStatus(state, '', false);
        state.loadPromise = window.APABFR2.loadLayer(state.path)
            .then(function (geojson) {
                state.geoJsonLayer = createLayer(state, geojson);
                if (state.checkbox.checked) {
                    state.geoJsonLayer.addTo(map);
                    setLayerStatus(state, '', false);
                    updateLegend();

                    var bounds = state.geoJsonLayer.getBounds();
                    if (state.definition.initiallyVisible && bounds.isValid()) {
                        map.fitBounds(bounds, { padding: [22, 22], maxZoom: 12 });
                    }
                } else {
                    setLayerStatus(state, '', false);
                }
            })
            .catch(function (error) {
                console.error('Não foi possível carregar a camada ' + state.path + ':', error);
                state.checkbox.checked = false;
                var retryMessage = window.location.protocol === 'file:'
                    ? 'A leitura de GeoJSON requer um servidor HTTP local; abra o projeto por HTTP e tente novamente.'
                    : 'Falha ao carregar os dados publicados; verifique a conexão e marque novamente para tentar.';
                setLayerStatus(state, retryMessage, true);
                updateLegend();
            })
            .finally(function () {
                state.loadPromise = null;
            });

        return state.loadPromise;
    }

    function handleLayerChange(state) {
        if (state.checkbox.checked) {
            if (state.geoJsonLayer) {
                state.geoJsonLayer.addTo(map);
                setLayerStatus(state, '', false);
                updateLegend();
                return;
            }
            loadLayer(state);
            return;
        }

        if (state.geoJsonLayer && map.hasLayer(state.geoJsonLayer)) {
            map.removeLayer(state.geoJsonLayer);
        }
        setLayerStatus(state, '', false);
        updateLegend();
    }

    function mapCatalogLayers(categories, mapLayers) {
        // Join friendly labels to the loader's raw catalog records by folder and table.
        var metadataByLayer = new Map();
        categories.forEach(function (category) {
            category.layers.forEach(function (layer) {
                var key = category.folder.toLocaleLowerCase('pt-BR') + '\u0000' +
                    layer.table.toLocaleLowerCase('pt-BR');
                metadataByLayer.set(key, {
                    folder: category.folder,
                    label: category.label,
                    name: layer.name
                });
            });
        });

        var availableByFolder = new Map();
        mapLayers.forEach(function (mapLayer) {
            if (!mapLayer || typeof mapLayer.tabela !== 'string' || typeof mapLayer.pasta !== 'string') {
                return;
            }
            var folder = mapLayer.pasta.split('/')[0];
            var key = folder.toLocaleLowerCase('pt-BR') + '\u0000' +
                mapLayer.tabela.toLocaleLowerCase('pt-BR');
            var metadata = metadataByLayer.get(key);
            if (!metadata) {
                return;
            }
            if (!availableByFolder.has(metadata.folder)) {
                availableByFolder.set(metadata.folder, {
                    folder: metadata.folder,
                    label: metadata.label,
                    layers: []
                });
            }
            availableByFolder.get(metadata.folder).layers.push({
                name: metadata.name,
                table: mapLayer.tabela,
                sourceLayer: mapLayer
            });
        });

        return categories.map(function (category) {
            return availableByFolder.get(category.folder);
        }).filter(function (category) {
            return Boolean(category && category.layers.length);
        });
    }

    function renderLayers(categories) {
        var legend = layerList.querySelector('legend');
        layerList.replaceChildren();
        if (legend) {
            layerList.appendChild(legend);
        }
        layerStates.clear();

        var paletteIndex = 0;
        var layerIndex = 0;
        var availableCount = 0;
        categories.forEach(function (category) {
            var group = document.createElement('details');
            var heading = document.createElement('summary');
            var groupLayers = document.createElement('div');
            group.className = 'geo-layer-group';
            group.dataset.folder = category.folder;
            group.open = category.layers.some(function (layer) {
                return Boolean((config.definitions[layer.table] || {}).initiallyVisible);
            });
            heading.className = 'geo-layer-group-title';
            heading.textContent = category.label + ' (' + category.layers.length + ')';
            groupLayers.className = 'geo-layer-group-items';
            group.appendChild(heading);

            category.layers.forEach(function (catalogLayer) {
                var path = catalogLayer.sourceLayer.tabela;
                var configured = config.definitions[path] || {};
                var definition = {
                    name: catalogLayer.name,
                    color: configured.color || palette[paletteIndex % palette.length],
                    initiallyVisible: Boolean(configured.initiallyVisible)
                };
                var item = document.createElement('div');
                var checkbox = document.createElement('input');
                var textWrapper = document.createElement('label');
                var name = document.createElement('span');
                var colorPicker = document.createElement('input');
                var status = document.createElement('span');
                var state = {
                    path: path,
                    folder: category.folder,
                    folderLabel: category.label,
                    definition: definition,
                    checkbox: checkbox,
                    status: status,
                    geometryType: '',
                    geoJsonLayer: null,
                    loadPromise: null
                };

                paletteIndex += 1;
                availableCount += 1;
                item.className = 'geo-layer-option';
                item.dataset.searchText = (definition.name + ' ' + category.label)
                    .toLocaleLowerCase('pt-BR');
                checkbox.type = 'checkbox';
                checkbox.id = 'geo-layer-toggle-' + layerIndex;
                checkbox.checked = definition.initiallyVisible;
                checkbox.setAttribute('aria-label', definition.name);
                textWrapper.htmlFor = checkbox.id;
                colorPicker.type = 'color';
                colorPicker.className = 'geo-layer-color';
                colorPicker.value = definition.color;
                colorPicker.setAttribute('aria-label', 'Alterar a cor da camada ' + definition.name);
                name.className = 'geo-layer-label';
                name.textContent = definition.name;
                status.className = 'geo-layer-status';
                textWrapper.appendChild(name);
                textWrapper.appendChild(status);
                item.appendChild(checkbox);
                item.appendChild(textWrapper);
                item.appendChild(colorPicker);
                groupLayers.appendChild(item);
                layerStates.set(path, state);
                checkbox.addEventListener('change', function () {
                    handleLayerChange(state);
                });
                colorPicker.addEventListener('input', function () {
                    updateLayerColor(state, colorPicker.value);
                });

                if (checkbox.checked) {
                    loadLayer(state);
                }
                layerIndex += 1;
            });

            group.appendChild(groupLayers);
            layerList.appendChild(group);
        });

        if (!availableCount) {
            var empty = document.createElement('p');
            empty.className = 'geo-catalog-status';
            empty.textContent = 'O catálogo não disponibiliza camadas GeoJSON para este mapa.';
            layerList.appendChild(empty);
        }
        updateLegend();
    }

    function filterLayers() {
        var query = layerSearch.value.trim().toLocaleLowerCase('pt-BR');
        var visibleCount = 0;

        Array.from(layerList.querySelectorAll('.geo-layer-option')).forEach(function (item) {
            var matches = item.dataset.searchText.indexOf(query) !== -1;
            item.hidden = !matches;
            if (matches) {
                visibleCount += 1;
            }
        });
        Array.from(layerList.querySelectorAll('.geo-layer-group')).forEach(function (group) {
            var visibleLayers = group.querySelectorAll('.geo-layer-option:not([hidden])').length;
            group.hidden = visibleLayers === 0;
            if (query && visibleLayers) {
                group.open = true;
            }
        });

        layerNoResults.hidden = visibleCount > 0 || !query;
    }

    function loadCatalog() {
        catalogStatus.textContent = 'Consultando catálogo de camadas…';
        Promise.all([
            window.APABFR2.getCatalog(),
            window.APABFR2.listLayers()
        ]).then(function (results) {
            var catalog = window.DADOS_GEOGRAFICOS_CATALOGO.parse(results[0], downloadBaseUrl);
            var categories = mapCatalogLayers(catalog.categories, results[1]);
            renderLayers(categories);
            var layerCount = categories.reduce(function (count, category) {
                return count + category.layers.length;
            }, 0);
            catalogStatus.textContent = layerCount
                ? layerCount + (layerCount === 1 ? ' camada disponível.' : ' camadas disponíveis.')
                : 'Nenhuma camada está disponível.';
        }).catch(function (error) {
            console.error('Não foi possível carregar as camadas geográficas do catálogo:', error);
            catalogStatus.textContent = 'Não foi possível carregar o catálogo de camadas: ' + error.message;
            catalogStatus.classList.add('is-error');
            renderLayers([]);
        });
    }

    map.on('layeradd layerremove', function () {
        updateLegend();
    });
    layerSearch.addEventListener('input', filterLayers);
    downloadOpenButton.addEventListener('click', function () {
        downloadDialog.showModal();
    });
    downloadCloseButton.addEventListener('click', function () {
        downloadDialog.close();
        downloadOpenButton.focus();
    });
    downloadSelectedButton.addEventListener('click', function () {
        var jobs = Array.from(downloadCategories.querySelectorAll('.geo-download-format input:checked')).map(function (input) {
            return {
                url: input.dataset.url,
                filename: input.dataset.filename,
                status: input.closest('.geo-download-layer').querySelector('.geo-download-status')
            };
        });
        downloadFilesSequentially(jobs, downloadSelectedButton, downloadStatus);
    });
    loadDownloadCatalog();
    loadCatalog();
}());
