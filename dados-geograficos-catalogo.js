(function (global) {
    'use strict';

    var categories = [
        { folder: '01_Territorio', label: 'Território' },
        { folder: '02_Meio_fisico', label: 'Meio físico' },
        { folder: '03_Biodiversidade', label: 'Biodiversidade' },
        { folder: '04_Socioambiental', label: 'Socioambiental' },
        { folder: '05_Gestao', label: 'Gestão' },
        { folder: '06_Infraestrutura', label: 'Infraestrutura' }
    ];
    var formatDefinitions = {
        geojson: { extension: '.geojson', key: 'geojson', label: 'GeoJSON' },
        kml: { extension: '.kml', key: 'kml', label: 'KML' },
        gpkg: { extension: '.gpkg', key: 'geopackage', label: 'GeoPackage (.gpkg)' },
        shapefile: { extension: '.zip', key: 'shapefile', label: 'Shapefile (.zip)' }
    };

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

        var grouped = categories.map(function (category) {
            return { folder: category.folder, label: category.label, layers: [] };
        });
        var otherCategory = { folder: 'outras', label: 'Outras categorias', layers: [] };

        catalog.camadas.forEach(function (layer) {
            if (!layer || typeof layer !== 'object'
                || typeof layer.pasta !== 'string'
                || typeof layer.tabela !== 'string'
                || !layer.formatos
                || typeof layer.formatos !== 'object'
                || Array.isArray(layer.formatos)) {
                throw new Error('O catálogo contém uma camada com estrutura inválida.');
            }

            var folder = layer.pasta.split('/')[0];
            if (folder.toLocaleLowerCase('pt-BR') === '07_licenciamento'
                || (typeof layer.esquema === 'string'
                    && layer.esquema.toLocaleLowerCase('pt-BR') === '07_licenciamento')) {
                return;
            }

            var category = grouped.find(function (item) {
                return item.folder === folder;
            }) || otherCategory;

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

            category.layers.push({
                name: layer.tabela,
                table: layer.tabela,
                formats: formats
            });
        });

        var result = {
            title: typeof catalog.titulo === 'string' ? catalog.titulo : '',
            source: typeof catalog.fonte_oficial === 'string' ? catalog.fonte_oficial : 'Neon/PostGIS',
            generatedAt: typeof catalog.gerado_em === 'string' ? catalog.gerado_em : '',
            categories: grouped
        };
        if (otherCategory.layers.length) {
            result.categories.push(otherCategory);
        }
        return result;
    }

    global.DADOS_GEOGRAFICOS_CATALOGO = { parse: parse };
}(window));
