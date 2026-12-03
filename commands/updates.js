
const {
    SlashCommandBuilder,
    EmbedBuilder
} = require("discord.js");

const axios = require("axios");
const cheerio = require("cheerio");

const FUENTES = {
    staging: "https://rust.wiki/coming-soon",
    gameData: "https://rust.wiki/game-data-changes",
    official: "https://rust.facepunch.com/changes",
    updates: "https://rust.wiki/updates"
};

const DEEPL_API_URL = "https://api-free.deepl.com/v2/translate";

const COLORES = {
    principal: 0xD35400,
    staging: 0xE67E22,
    oficial: 0x2ECC71,
    cambios: 0x3498DB
};

function limpiarTexto(texto) {
    return String(texto || "")
        .replace(/\s+/g, " ")
        .replace(/\u00a0/g, " ")
        .trim();
}

function limitar(texto, maximo = 900) {
    texto = limpiarTexto(texto);

    if (texto.length <= maximo) {
        return texto;
    }

    return texto.slice(0, maximo - 3).trimEnd() + "...";
}

function eliminarDuplicados(lista) {
    const vistos = new Set();

    return lista.filter(item => {
        const clave = limpiarTexto(item).toLowerCase();

        if (!clave || vistos.has(clave)) {
            return false;
        }

        vistos.add(clave);
        return true;
    });
}

async function obtenerPagina(url) {
    const respuesta = await axios.get(url, {
        timeout: 25000,
        headers: {
            "User-Agent": "RustLogix/2.0",
            Accept: "text/html,application/xhtml+xml"
        }
    });

    return cheerio.load(respuesta.data);
}

// Traducción opcional mediante DeepL.
async function traducirTextos(textos) {
    const originales = textos.map(limpiarTexto);

    if (!originales.length) {
        return [];
    }

    const apiKey = process.env.DEEPL_API_KEY;

    if (!apiKey) {
        return originales;
    }

    try {
        const respuesta = await axios.post(
            DEEPL_API_URL,
            {
                text: originales,
                target_lang: "ES"
            },
            {
                timeout: 25000,
                headers: {
                    Authorization: `DeepL-Auth-Key ${apiKey}`,
                    "Content-Type": "application/json"
                }
            }
        );

        const traducciones = respuesta.data?.translations;

        if (!Array.isArray(traducciones)) {
            return originales;
        }

        return originales.map((original, i) => {
            return limpiarTexto(traducciones[i]?.text) || original;
        });

    } catch (error) {
        console.error(
            "Error DeepL:",
            error.response?.data || error.message
        );

        return originales;
    }
}

// Extrae contenido de una sección HTML.
function extraerSeccion($, root, expresion, limite = 12) {
    const resultado = [];

    const encabezado = root.find("h1, h2, h3, h4")
        .filter((_, elemento) => {
            return expresion.test(
                limpiarTexto($(elemento).text())
            );
        })
        .first();

    if (!encabezado.length) {
        return resultado;
    }

    const nivel = Number(encabezado[0].tagName.slice(1));

    encabezado.nextAll().each((_, elemento) => {
        const tag = elemento.tagName?.toLowerCase();

        if (/^h[1-4]$/.test(tag || "")) {
            const siguienteNivel = Number(tag.slice(1));

            if (siguienteNivel <= nivel) {
                return false;
            }

            return;
        }

        const nodo = $(elemento);

        const candidatos = nodo
            .find("p, li, tr")
            .addBack("p, li, tr");

        if (candidatos.length) {
            candidatos.each((_, contenido) => {
                const texto = limpiarTexto($(contenido).text());

                if (texto.length >= 20) {
                    resultado.push(texto);
                }
            });
        } else {
            const texto = limpiarTexto(nodo.text());

            if (texto.length >= 30 && texto.length < 1200) {
                resultado.push(texto);
            }
        }
    });

    return eliminarDuplicados(resultado).slice(0, limite);
}

// Extrae las modificaciones del registro de builds.
function extraerGameData($) {
    const cambios = [];

    $("table tr").each((_, fila) => {
        const columnas = $(fila)
            .find("th, td")
            .map((_, celda) => limpiarTexto($(celda).text()))
            .get();

        if (columnas.length < 4) {
            return;
        }

        if (!/^\d{5,}$/.test(columnas[0])) {
            return;
        }

        cambios.push({
            build: columnas[0],
            fecha: columnas[1],
            agregados: columnas[2],
            modificados: columnas[3],
            eliminados: columnas[4] || "0"
        });
    });

    return cambios.slice(0, 5);
}

// Obtiene el contenido de Staging.
async function obtenerStaging() {
    const $ = await obtenerPagina(FUENTES.staging);
    const root = $("main").first().length
        ? $("main").first()
        : $("body");

    const secciones = [];

    const novedades = extraerSeccion(
        $,
        root,
        /new on the staging branch/i,
        12
    );

    const cambios = extraerSeccion(
        $,
        root,
        /other changes on the test branch/i,
        15
    );

    const balance = extraerSeccion(
        $,
        root,
        /stats\s*&\s*balance/i,
        12
    );

    const configuracion = extraerSeccion(
        $,
        root,
        /server settings\s*&\s*commands/i,
        8
    );

    const pistas = extraerSeccion(
        $,
        root,
        /hints from the game code/i,
        8
    );

    if (novedades.length) {
        secciones.push({
            titulo: "Nuevos objetos en Staging",
            tipo: "staging",
            items: novedades
        });
    }

    if (balance.length) {
        secciones.push({
            titulo: "Estadísticas y balance",
            tipo: "staging",
            items: balance
        });
    }

    if (configuracion.length) {
        secciones.push({
            titulo: "Configuración y comandos",
            tipo: "staging",
            items: configuracion
        });
    }

    if (cambios.length) {
        secciones.push({
            titulo: "Otros cambios experimentales",
            tipo: "staging",
            items: cambios
        });
    }

    if (pistas.length) {
        secciones.push({
            titulo: "Posibles novedades detectadas en código",
            tipo: "pistas",
            items: pistas
        });
    }

    return secciones;
}

// Obtiene las novedades oficiales.
async function obtenerCambiosOficiales() {
    const $ = await obtenerPagina(FUENTES.official);

    const root = $("main").first().length
        ? $("main").first()
        : $("body");

    const categorias = [
        {
            titulo: "Nuevas características",
            expresion: /^features$/i
        },
        {
            titulo: "Mejoras y modificaciones",
            expresion: /^improvements$/i
        },
        {
            titulo: "Correcciones",
            expresion: /^fixed$/i
        }
    ];

    const resultado = [];

    for (const categoria of categorias) {
        const items = extraerSeccion(
            $,
            root,
            categoria.expresion,
            12
        );

        if (items.length) {
            resultado.push({
                titulo: categoria.titulo,
                tipo: "oficial",
                items
            });
        }
    }

    return resultado;
}

// Consulta las diferencias entre builds.
async function obtenerDatosBuild() {
    const $ = await obtenerPagina(FUENTES.gameData);

    const builds = extraerGameData($);

    return builds.map(build => ({
        titulo: `Build ${build.build}`,
        tipo: "cambios",
        items: [
            `Fecha: ${build.fecha}`,
            `Objetos añadidos: ${build.agregados}`,
            `Elementos modificados: ${build.modificados}`,
            `Elementos eliminados: ${build.eliminados}`
        ]
    }));
}

function crearEmbed(titulo, descripcion, color, secciones, footer) {
    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(titulo)
        .setDescription(descripcion)
        .setTimestamp()
        .setFooter({
            text: footer
        });

    for (const seccion of secciones) {
        const emoji =
            seccion.tipo === "oficial" ? "🟢" :
            seccion.tipo === "pistas" ? "🔍" :
            seccion.tipo === "cambios" ? "📊" :
            "🟠";

        for (const item of seccion.items.slice(0, 8)) {
            if (embed.data.fields?.length >= 24) {
                return embed;
            }

            embed.addFields({
                name: limitar(
                    `${emoji} ${seccion.titulo}`,
                    250
                ),
                value: limitar(item, 900)
            });
        }
    }

    return embed;
}

// Prepara varios embeds respetando los límites de Discord.
async function prepararEmbeds(secciones) {
    const elementos = [];

    for (const seccion of (secciones || [])) {
        for (const item of (seccion.items || [])) {
            const texto = limitar(item, 850);

            if (!texto) continue;

            elementos.push({
                titulo: limitar(seccion.titulo || "Cambios de Rust", 100),
                tipo: seccion.tipo || "cambios",
                texto
            });
        }
    }

    if (!elementos.length) {
        return [];
    }

    const traducciones = await traducirTextos(
        elementos.map(item => item.texto)
    );

    elementos.forEach((item, i) => {
        item.texto = limitar(traducciones[i] || item.texto, 850);
    });

    const grupos = [];
    const MAX_CARACTERES_GRUPO = 4300;
    const MAX_CAMPOS_GRUPO = 20;

    for (const elemento of elementos) {
        let grupo = grupos[grupos.length - 1];

        const coste = elemento.titulo.length + elemento.texto.length;

        const caracteresUsados = grupo
            ? grupo.reduce((total, item) => {
                return total +
                    item.titulo.length +
                    item.items.reduce((suma, texto) => suma + texto.length, 0);
            }, 0)
            : 0;

        if (
            !grupo ||
            grupo.length >= MAX_CAMPOS_GRUPO ||
            caracteresUsados + coste > MAX_CARACTERES_GRUPO
        ) {
            grupo = [];
            grupos.push(grupo);
        }

        grupo.push({
            titulo: elemento.titulo,
            tipo: elemento.tipo,
            items: [elemento.texto]
        });
    }

    return grupos.slice(0, 8).map((grupo, i) => {
        const hayOficial = grupo.some(
            item => item.tipo === "oficial"
        );

        return crearEmbed(
            i === 0
                ? "📰 RUSTLOGIX | Centro de actualizaciones"
                : `📰 RUSTLOGIX | Actualizaciones (${i + 1})`,
            i === 0
                ? "Información del desarrollo de Rust, cambios de Staging y novedades oficiales de Facepunch."
                : "Continuación de los cambios detectados.",
            hayOficial ? COLORES.oficial : COLORES.principal,
            grupo,
            "RustLogix • Información de desarrollo de Rust"
        );
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("updates")
        .setDescription(
            "Consulta novedades, cambios y contenido próximo de Rust"
        ),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            console.log("🔎 RustLogix: consultando actualizaciones...");

            console.log("🧪 Consultando Staging...");
            const staging = await Promise.allSettled([obtenerStaging()]);
            console.log("🧪 Staging:", staging[0].status);

            console.log("🟢 Consultando Facepunch...");
            const oficial = await Promise.allSettled([obtenerCambiosOficiales()]);
            console.log("🟢 Facepunch:", oficial[0].status);

            console.log("📊 Consultando Game Data...");
            const builds = await Promise.allSettled([obtenerDatosBuild()]);
            console.log("📊 Game Data:", builds[0].status);

            const resultados = [
                staging[0],
                oficial[0],
                builds[0]
            ];

            const secciones = [];

            resultados.forEach((resultado, indice) => {
                if (resultado.status === "fulfilled") {
                    secciones.push(...resultado.value);
                } else {
                    const fuentes = [
                        "Staging",
                        "Facepunch",
                        "Game Data"
                    ];

                    console.error(
                        `Error consultando ${fuentes[indice]}:`,
                        resultado.reason?.message
                    );
                }
            });

            if (!secciones.length) {
                await interaction.editReply({
                    content:
                        "⚠️ No pude obtener información de las fuentes de Rust.\n" +
                        "Inténtalo nuevamente más tarde."
                });

                return;
            }

            const embeds = await prepararEmbeds(secciones);

            if (!embeds.length) {
                await interaction.editReply({
                    content: "No hay cambios disponibles para mostrar."
                });

                return;
            }

            // Clasificación de fuentes y advertencias.
            const resumen = new EmbedBuilder()
                .setColor(COLORES.principal)
                .setTitle("🔎 Estado de las fuentes")
                .setDescription(
                    [
                        `🧪 Staging: ${resultados[0].status === "fulfilled" ? "Consultado" : "No disponible"}`,
                        `🟢 Facepunch: ${resultados[1].status === "fulfilled" ? "Consultado" : "No disponible"}`,
                        `📊 Builds: ${resultados[2].status === "fulfilled" ? "Consultado" : "No disponible"}`,
                        "",
                        "**Importante:** los cambios de Staging son experimentales. No significa que todos vayan a llegar al próximo Force Wipe.",
                        "",
                        `[Ver novedades de Staging](${FUENTES.staging})`,
                        `[Ver cambios oficiales](${FUENTES.official})`,
                        `[Ver diferencias entre builds](${FUENTES.gameData})`
                    ].join("\n")
                )
                .setFooter({
                    text: "RustLogix • Fuentes externas consultadas en tiempo real"
                });

            await interaction.editReply({
                embeds: [
                    ...embeds,
                    resumen
                ]
            });

            console.log(
                `✅ /updates terminado: ${secciones.length} secciones.`
            );

        } catch (error) {
            console.error("❌ ERROR COMPLETO EN /updates:");
            console.error(error.stack || error);

            await interaction.editReply({
                content:
                    "❌ No pude consultar las novedades de Rust. " +
                    "Inténtalo nuevamente más tarde."
            });
        }
    }
};
