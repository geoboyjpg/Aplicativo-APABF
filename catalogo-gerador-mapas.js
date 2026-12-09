(function (global) {
    'use strict';

    global.CATALOGO_GERADOR_MAPAS = [
        {
            id: 'limite-apabf-revisado',
            name: 'Limites da APABF revisado',
            source: 'ICMBio — dados geográficos da APABF (Cloudflare R2)',
            schema: '05_gestao',
            table: 'limites_apabf_linha_revisado',
            format: 'r2',
            geometry: 'line',
            color: '#e1c900',
            stroke: '#4e4a16',
            opacity: 1,
            visible: true
        },
        {
            id: 'zoneamento',
            name: 'Zoneamento do Plano de Manejo',
            source: 'Neon/PostGIS — Plano de Manejo da APABF',
            schema: '05_gestao',
            table: 'zoneamento_apabf',
            format: 'r2',
            geometry: 'polygon',
            color: '#248c60',
            stroke: '#176341',
            opacity: 0.28,
            visible: true,
            legendField: 'Zonas',
            palette: ['#a4d65e', '#2a9d8f', '#e9c46a', '#f4a261', '#8ab17d', '#58a4b0', '#b5838d', '#9b5de5', '#d4a373']
        },
        {
            id: 'lagoas',
            name: 'Lagoas da APABF',
            source: 'Neon/PostGIS — Base de dados geográficos da APABF',
            schema: '02_meio_fisico',
            table: 'lagoas',
            format: 'r2',
            geometry: 'polygon',
            color: '#36a6c8',
            stroke: '#176b86',
            opacity: 0.42,
            visible: false
        },
        {
            id: 'ilhas-poligonos',
            name: 'Ilhas da APABF (polígonos)',
            source: 'Neon/PostGIS — Base de dados geográficos da APABF',
            schema: '01_territorio',
            table: 'ilhas_poligonos',
            format: 'r2',
            geometry: 'polygon',
            color: '#54a66b',
            stroke: '#27613a',
            opacity: 0.5,
            visible: false
        },
        {
            id: 'ilhas-pontos',
            name: 'Ilhas da APABF (pontos)',
            source: 'Neon/PostGIS — Base de dados geográficos da APABF',
            schema: '01_territorio',
            table: 'ilhas_pontos',
            format: 'r2',
            geometry: 'point',
            color: '#e28b32',
            stroke: '#774213',
            opacity: 1,
            visible: false
        },
        {
            id: 'sitios-arqueologicos',
            name: 'Sítios arqueológicos',
            source: 'Neon/PostGIS — Base de dados geográficos da APABF',
            schema: '04_socioambiental',
            table: 'sitios_arqueologicos',
            format: 'r2',
            geometry: 'point',
            color: '#8059a7',
            stroke: '#50356e',
            opacity: 1,
            visible: false
        },
        {
            id: 'trilhas',
            name: 'Trilhas Caminhos da Baleia Franca',
            source: 'Neon/PostGIS — Base de dados geográficos da APABF',
            schema: '06_infraestrutura',
            table: 'trilhas_apabf',
            format: 'r2',
            geometry: 'line',
            color: '#d65a31',
            stroke: '#9c3215',
            opacity: 0.95,
            visible: false
        }
    ];
}(window));
