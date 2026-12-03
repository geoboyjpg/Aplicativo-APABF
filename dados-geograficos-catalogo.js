(function (global) {
    'use strict';

    var folderNames = {
        '01_territorio': 'Território',
        '02_meio_fisico': 'Meio Físico',
        '03_biodiversidade': 'Biodiversidade',
        '04_socioambiental': 'Socioambiental',
        '05_gestao': 'Gestão',
        '06_infraestrutura': 'Infraestrutura',
        '07_licenciamento': 'Licenciamento'
    };
    var layerNames = {
        ilhas_poligonos: 'Ilhas (polígonos)',
        ilhas_pontos: 'Ilhas (pontos)',
        municipios_apabf: 'Municípios da APABF',
        lagoas: 'Lagoas',
        ocorrencias_fauna_individual_2015_2025: 'Ocorrências individuais de fauna (2015–2025)',
        sitios_arqueologicos: 'Sítios arqueológicos',
        areas_refugio: 'Áreas de refúgio',
        instrumentos_legais_linhas: 'Instrumentos legais de pesca (linhas)',
        instrumentos_legais_poligonos: 'Instrumentos legais de pesca (polígonos)',
        limites_apabf_linha_adaptado: 'Limite da APABF (linha adaptada)',
        limites_apabf_linha_revisado: 'Limite da APABF (linha revisada)',
        limites_apabf_poligono_adaptado: 'Limite da APABF (polígono adaptado)',
        limites_apabf_poligono_revisado: 'Limite da APABF (polígono revisado)',
        zoneamento_apabf: 'Zoneamento do Plano de Manejo APABF',
        ocorrencias_trilhas: 'Ocorrências em trilhas',
        trilhas_apabf: 'Trilhas da APABF'
    };
    var preservedTokens = {
        apabf: 'APABF',
        icmbio: 'ICMBio',
        ibama: 'IBAMA',
        mma: 'MMA',
        mpa: 'MPA',
        mapa: 'MAPA',
        sudepe: 'SUDEPE',
        mvt: 'MVT',
        r2: 'R2',
        geojson: 'GeoJSON',
        gpkg: 'GPKG',
        shp: 'SHP'
    };
    var lowercaseWords = new Set(['a', 'as', 'de', 'da', 'das', 'do', 'dos', 'e', 'em']);
    var formatDefinitions = {
        geojson: { extension: '.geojson', key: 'geojson', label: 'GeoJSON' },
        kml: { extension: '.kml', key: 'kml', label: 'KML' },
        gpkg: { extension: '.gpkg', key: 'geopackage', label: 'GeoPackage (.gpkg)' },
        shapefile: { extension: '.zip', key: 'shapefile', label: 'Shapefile (.zip)' }
    };

    function friendlyName(value) {
        var words = String(value || '').replace(/^\d+[_-]?/, '')
            .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .replace(/[_-]+/g, ' ')
            .trim()
            .split(/\s+/);
        return words.map(function (word, index) {
            var normalized = word.toLocaleLowerCase('pt-BR');
            if (preservedTokens[normalized]) {
                return preservedTokens[normalized];
            }
            if (index > 0 && lowercaseWords.has(normalized)) {
                return normalized;
            }
            return normalized.charAt(0).toLocaleUpperCase('pt-BR') + normalized.slice(1);
        }).join(' ');
    }

    function friendlyFolderName(folder) {
        return folderNames[String(folder).toLocaleLowerCase('pt-BR')] || friendlyName(folder);
    }

    function friendlyLayerName(table) {
        return layerNames[table] || friendlyName(table);
    }

    function folderOrder(folder) {
        var prefix = String(folder).match(/^(\d+)/);
        return prefix ? Number(prefix[1]) : Number.MAX_SAFE_INTEGER;
    }

    function formatFor(formatKey, file) {
        var format = formatDefinitions[formatKey];
        var filename = typeof file.arquivo === 'string' ? file.arquivo : '';
        return format && filename.toLocaleLowerCase('pt-BR').endsWith(format.extension)
            ? format
            : null;
    }

    function fileUrl(baseUrl, key) {
        if (typeof key !== 'string' || !key || key.indexOf('\\') !== -1) {
            return null;
        }

        var segments = key.split('/');
        if (segments.some(function (segment) {
            return !segment || segment === '.' || segment === '..';
        })) {
            return null;
        }

        var base;
        try {
            base = new URL(baseUrl);
        } catch (error) {
            return null;
        }
        if (base.protocol !== 'https:' || base.search || base.hash) {
            return null;
        }

        var baseSegments;
        try {
            baseSegments = base.pathname.split('/').filter(Boolean).map(decodeURIComponent);
        } catch (error) {
            return null;
        }
        if (baseSegments.length && baseSegments.every(function (segment, index) {
            return segments[index] === segment;
        })) {
            segments = segments.slice(baseSegments.length);
        }
        if (!segments.length) {
            return null;
        }

        var encodedKey = segments.map(function (segment) {
            return encodeURIComponent(segment).replace(/[!'()*]/g, function (character) {
                return '%' + character.charCodeAt(0).toString(16).toUpperCase();
            });
        }).join('/');
        return new URL(encodedKey, base.origin + base.pathname.replace(/\/?$/, '/')).href;
    }

    function parse(catalog, baseUrl) {
        if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.camadas)) {
            throw new Error('O catálogo não contém uma lista válida de camadas.');
        }

        var grouped = new Map();

        catalog.camadas.forEach(function (layer) {
            if (!layer || typeof layer !== 'object'
                || typeof layer.pasta !== 'string'
                || !layer.pasta.split('/')[0]
                || typeof layer.tabela !== 'string'
                || !layer.formatos
                || typeof layer.formatos !== 'object'
                || Array.isArray(layer.formatos)) {
                throw new Error('O catálogo contém uma camada com estrutura inválida.');
            }

            var folder = layer.pasta.split('/')[0];
            if (!grouped.has(folder)) {
                grouped.set(folder, {
                    folder: folder,
                    label: friendlyFolderName(folder),
                    layers: []
                });
            }

            var formats = Object.keys(layer.formatos).reduce(function (available, formatKey) {
                var file = layer.formatos[formatKey];
                if (!file || typeof file !== 'object' || typeof file.key !== 'string') {
                    return available;
                }
                var definition = formatFor(formatKey, file);
                var url = fileUrl(baseUrl, file.key);
                if (definition && url) {
                    available.push({
                        key: definition.key,
                        label: definition.label,
                        filename: file.arquivo.split('/').pop(),
                        url: url
                    });
                }
                return available;
            }, []);

            grouped.get(folder).layers.push({
                name: friendlyLayerName(layer.tabela),
                table: layer.tabela,
                formats: formats
            });
        });

        var categories = Array.from(grouped.values()).sort(function (first, second) {
            return folderOrder(first.folder) - folderOrder(second.folder) ||
                first.label.localeCompare(second.label, 'pt-BR');
        });
        categories.forEach(function (category) {
            category.layers.sort(function (first, second) {
                return first.name.localeCompare(second.name, 'pt-BR');
            });
        });

        var result = {
            title: typeof catalog.titulo === 'string' ? catalog.titulo : '',
            source: typeof catalog.fonte_oficial === 'string' ? catalog.fonte_oficial : 'Neon/PostGIS',
            generatedAt: typeof catalog.gerado_em === 'string' ? catalog.gerado_em : '',
            categories: categories
        };
        return result;
    }

    global.DADOS_GEOGRAFICOS_CATALOGO = { parse: parse };
}(window));
