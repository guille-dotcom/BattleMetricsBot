
const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const axios = require("axios");
const cheerio = require("cheerio");

const FUENTES = {
    staging: "https://rust.wiki/coming-soon",
    official: "https://rust.facepunch.com/changes"
};

const DEEPL_API_URL = "https://api-free.deepl.com/v2/translate";

const COLORES = {
    principal: 0xD35400,
    staging: 0xE67E22,
    oficial: 0x2ECC71
};

const TEMAS_RELEVANTES = [
    "weapon", "gun", "rifle", "pistol", "shotgun", "bow",
    "ammo", "bullet", "damage", "recoil", "aim", "attachment",
    "building", "build", "wall", "door", "foundation", "roof",
    "stairs", "deployable", "monument", "outpost", "bandit",
    "tunnel", "vehicle", "car", "horse", "helicopter", "boat",
    "submarine", "train", "loot", "crate", "barrel", "container",
    "npc", "scientist", "bradley", "animal", "wolf", "bear",
    "shark", "inventory", "craft", "blueprint", "research",
    "workbench", "food", "water", "radiation", "cold", "healing",
    "health", "spawn", "respawn", "performance", "optimization",
    "fps", "crash", "stability", "interface", "map", "terrain",
    "electricity", "industrial", "turret", "trap", "rocket",
    "explosive", "raid"
];

const TEMAS_ES = [
    "arma", "armas", "rifle", "pistola", "escopeta", "arco",
    "munición", "daño", "retroceso", "construcción", "pared",
    "puerta", "fundación", "techo", "escalera", "monumento",
    "vehículo", "coche", "caballo", "helicóptero", "barco",
    "submarino", "tren", "botín", "caja", "barril", "contenedor",
    "npc", "científico", "animal", "lobo", "oso", "tiburón",
    "inventario", "fabricación", "plano", "investigación",
    "comida", "agua", "radiación", "frío", "curación", "salud",
    "rendimiento", "optimización", "interfaz", "mapa",
    "electricidad", "torreta", "trampa", "cohete", "explosivo",
    "saqueo"
];

function limpiarTexto(texto) {
    return String(texto || "")
        .replace(/\s+/g, " ")
        .replace(/\u00a0/g, " ")
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .trim();
}

function limitar(texto, maximo = 950) {
    texto = limpiarTexto(texto);

    if (texto.length <= maximo) return texto;

    return texto.slice(0, maximo - 3).trimEnd() + "...";
}

function normalizarClave(texto) {
    return limpiarTexto(texto)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

function eliminarDuplicados(items) {
    const vistos = new Set();

    return items.filter(item => {
        const clave = normalizarClave(item.texto || item);

        if (!clave || vistos.has(clave)) return false;

        vistos.add(clave);
        return true;
    });
}

async function obtenerPagina(url) {
    const respuesta = await axios.get(url, {
        timeout: 25000,
        headers: {
            "User-Agent": "RustLogix/3.0",
            Accept: "text/html,application/xhtml+xml"
        }
    });

    return cheerio.load(respuesta.data);
}

async function traducirTextos(textos) {
    const originales = textos.map(limpiarTexto);

    if (!originales.length) return [];

    const apiKey = process.env.DEEPL_API_KEY;

    if (!apiKey) {
        console.warn("⚠️ DEEPL_API_KEY no configurada.");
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

        if (!Array.isArray(traducciones)) return originales;

        return originales.map((original, i) =>
            limpiarTexto(traducciones[i]?.text) || original
        );

    } catch (error) {
        console.error(
            "RustLogix /updates - Error DeepL:",
            error.response?.data || error.message
        );

        return originales;
    }
}

function esCambioRelevante(texto) {
    const contenido = limpiarTexto(texto).toLowerCase();

    if (contenido.length < 18) return false;

    return [...TEMAS_RELEVANTES, ...TEMAS_ES]
        .some(tema => contenido.includes(tema));
}

function extraerSeccion($, root, expresion, limite = 30) {
    const resultado = [];

    const encabezado = root.find("h1, h2, h3, h4")
        .filter((_, elemento) =>
            expresion.test(limpiarTexto($(elemento).text()))
        )
        .first();

    if (!encabezado.length) return resultado;

    const nivel = Number(encabezado[0].tagName.slice(1));

    encabezado.nextAll().each((_, elemento) => {
        const tag = elemento.tagName?.toLowerCase();

        if (/^h[1-4]$/.test(tag || "")) {
            if (Number(tag.slice(1)) <= nivel) return false;
            return;
        }

        const nodo = $(elemento);

        const candidatos = nodo
            .find("p, li, tr")
            .addBack("p, li, tr");

        if (candidatos.length) {
            candidatos.each((_, contenido) => {
                const texto = limpiarTexto($(contenido).text());

                if (texto.length >= 18 && texto.length <= 1800) {
                    resultado.push(texto);
                }
            });
        } else {
            const texto = limpiarTexto(nodo.text());

            if (texto.length >= 30 && texto.length <= 1200) {
                resultado.push(texto);
            }
        }
    });

    return eliminarDuplicados(resultado).slice(0, limite);
}

function clasificarCambio(texto) {
    const t = texto.toLowerCase();

    const categorias = [
        {
            nombre: "🔫 Armas y combate",
            claves: ["weapon", "gun", "rifle", "pistol", "shotgun", "bow", "ammo", "damage", "recoil", "arma", "armas", "daño", "munición"]
        },
        {
            nombre: "🏗️ Construcción",
            claves: ["building", "build", "wall", "door", "foundation", "roof", "stairs", "construcción", "pared", "puerta"]
        },
        {
            nombre: "🗺️ Monumentos y mundo",
            claves: ["monument", "outpost", "bandit", "tunnel", "map", "terrain", "monumento", "mapa", "terreno"]
        },
        {
            nombre: "🚗 Vehículos",
            claves: ["vehicle", "car", "horse", "helicopter", "boat", "submarine", "train", "vehículo", "coche", "caballo", "helicóptero", "barco", "tren"]
        },
        {
            nombre: "📦 Botín y objetos",
            claves: ["loot", "crate", "barrel", "container", "deployable", "inventory", "blueprint", "botín", "caja", "barril", "inventario", "plano"]
        },
        {
            nombre: "🤖 NPC y animales",
            claves: ["npc", "scientist", "bradley", "animal", "wolf", "bear", "shark", "científico", "lobo", "oso"]
        },
        {
            nombre: "❤️ Supervivencia y mecánicas",
            claves: ["food", "water", "radiation", "cold", "healing", "health", "spawn", "respawn", "comida", "agua", "radiación", "curación", "salud"]
        },
        {
            nombre: "⚙️ Rendimiento e interfaz",
            claves: ["performance", "optimization", "fps", "crash", "stability", "ui", "interface", "rendimiento", "optimización", "interfaz"]
        },
        {
            nombre: "⚡ Electricidad e industria",
            claves: ["electricity", "industrial", "water pump", "turret", "trap", "electricidad", "torreta", "trampa"]
        }
    ];

    const encontrada = categorias.find(categoria =>
        categoria.claves.some(clave => t.includes(clave))
    );

    return encontrada?.nombre || "📰 Cambios de Rust";
}

function crearExplicacion(texto) {
    return limitar(texto, 850);
}

function prepararElemento(texto, tipo, url) {
    return {
        texto: limpiarTexto(texto),
        categoria: clasificarCambio(texto),
        estado: tipo === "oficial"
            ? "Confirmado por Facepunch"
            : "En pruebas · Staging",
        tipo,
        url
    };
}

async function obtenerStaging() {
    const $ = await obtenerPagina(FUENTES.staging);

    const root = $("main").first().length
        ? $("main").first()
        : $("body");

    const secciones = [
        ...extraerSeccion(
            $,
            root,
            /new on the staging branch/i,
            30
        ),
        ...extraerSeccion(
            $,
            root,
            /other changes on the test branch/i,
            30
        ),
        ...extraerSeccion(
            $,
            root,
            /stats\s*&\s*balance/i,
            20
        )
    ];

    return eliminarDuplicados(secciones)
        .filter(esCambioRelevante)
        .map(texto =>
            prepararElemento(texto, "staging", FUENTES.staging)
        );
}

async function obtenerCambiosOficiales() {
    const $ = await obtenerPagina(FUENTES.official);

    const root = $("main").first().length
        ? $("main").first()
        : $("body");

    const categorias = [
        /^features$/i,
        /^improvements$/i,
        /^fixed$/i
    ];

    const cambios = categorias.flatMap(expresion =>
        extraerSeccion($, root, expresion, 30)
    );

    return eliminarDuplicados(cambios)
        .filter(esCambioRelevante)
        .map(texto =>
            prepararElemento(texto, "oficial", FUENTES.official)
        );
}

// Cada embed se mantiene por debajo del límite individual.
// Los embeds se enviarán en mensajes independientes.
function crearEmbeds(cambios) {
    const MAX_CARACTERES = 4500;
    const MAX_CAMPOS = 10;

    const grupos = [];

    let grupo = [];
    let caracteres = 0;

    for (const cambio of cambios) {
        const explicacion = crearExplicacion(cambio.texto);

        const valor = [
            `**Qué cambia:** ${explicacion}`,
            `**Estado:** ${cambio.estado}`,
            `**Fuente:** [Consultar publicación original](${cambio.url})`
        ].join("\n");

        const campo = {
            name: limitar(cambio.categoria, 250),
            value: limitar(valor, 1024),
            inline: false
        };

        const coste = campo.name.length + campo.value.length;

        if (
            grupo.length >= MAX_CAMPOS ||
            caracteres + coste > MAX_CARACTERES
        ) {
            if (grupo.length) grupos.push(grupo);

            grupo = [];
            caracteres = 0;
        }

        grupo.push(campo);
        caracteres += coste;
    }

    if (grupo.length) grupos.push(grupo);

    return grupos.map((campos, indice) => {
        const hayOficial = campos.some(campo =>
            campo.value.includes("Confirmado por Facepunch")
        );

        const embed = new EmbedBuilder()
            .setColor(
                hayOficial
                    ? COLORES.oficial
                    : COLORES.principal
            )
            .setTitle(
                indice === 0
                    ? "📰 RUSTLOGIX | Cambios de Rust"
                    : `📰 RUSTLOGIX | Cambios (${indice + 1})`
            )
            .setDescription(
                "Cambios relevantes para los jugadores. Información oficial y novedades en pruebas."
            )
            .addFields(campos)
            .setTimestamp()
            .setFooter({
                text: "RustLogix • Desarrollo de Rust"
            });

        const datos = embed.toJSON();

        const total =
            (datos.title?.length || 0) +
            (datos.description?.length || 0) +
            (datos.footer?.text?.length || 0) +
            datos.fields.reduce(
                (suma, campo) =>
                    suma + campo.name.length + campo.value.length,
                0
            );

        if (total > 6000) {
            throw new Error(
                `Embed ${indice + 1} supera los 6000 caracteres: ${total}`
            );
        }

        return embed;
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("updates")
        .setDescription(
            "Consulta cambios relevantes y novedades de Rust"
        ),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            console.log(
                "🔎 RustLogix: consultando cambios relevantes de Rust..."
            );

            const [staging, oficial] = await Promise.allSettled([
                obtenerStaging(),
                obtenerCambiosOficiales()
            ]);

            console.log("🧪 Staging:", staging.status);
            console.log("🟢 Facepunch:", oficial.status);

            const cambios = [];

            if (staging.status === "fulfilled") {
                cambios.push(...staging.value);
            } else {
                console.error(
                    "❌ Error Staging:",
                    staging.reason?.stack || staging.reason
                );
            }

            if (oficial.status === "fulfilled") {
                cambios.push(...oficial.value);
            } else {
                console.error(
                    "❌ Error Facepunch:",
                    oficial.reason?.stack || oficial.reason
                );
            }

            const unicos = eliminarDuplicados(cambios);

            if (!unicos.length) {
                await interaction.editReply({
                    content:
                        "ℹ️ No encontré cambios relevantes para jugadores en las fuentes consultadas. Esto no significa necesariamente que no existan novedades."
                });

                return;
            }

            console.log(
                `📝 Cambios relevantes encontrados: ${unicos.length}`
            );

            const traducciones = await traducirTextos(
                unicos.map(cambio => cambio.texto)
            );

            unicos.forEach((cambio, indice) => {
                cambio.texto =
                    traducciones[indice] || cambio.texto;

                cambio.categoria =
                    clasificarCambio(cambio.texto);
            });

            const ordenados = [
                ...unicos.filter(cambio => cambio.tipo === "oficial"),
                ...unicos.filter(cambio => cambio.tipo === "staging")
            ];

            const embeds = crearEmbeds(ordenados);

            if (!embeds.length) {
                await interaction.editReply({
                    content:
                        "ℹ️ No hay cambios disponibles para mostrar."
                });

                return;
            }

            console.log(
                `📨 Preparando ${embeds.length} mensajes con ${ordenados.length} cambios.`
            );

            // IMPORTANTE:
            // No enviar varios embeds juntos.
            // Discord suma sus caracteres y aplica un límite
            // de 6000 caracteres al mensaje completo.

            await interaction.editReply({
                embeds: [embeds[0]]
            });

            // Cada mensaje adicional contiene un solo embed.
            for (let i = 1; i < embeds.length; i++) {
                await interaction.followUp({
                    embeds: [embeds[i]]
                });
            }

            console.log(
                `✅ /updates terminado: ${ordenados.length} cambios publicados en ${embeds.length} mensajes.`
            );

        } catch (error) {
            console.error("❌ ERROR COMPLETO EN /updates:");
            console.error(error.stack || error);

            try {
                await interaction.editReply({
                    content:
                        "❌ No pude consultar o publicar las novedades de Rust. Inténtalo nuevamente más tarde."
                });
            } catch (errorRespuesta) {
                console.error(
                    "❌ Error enviando respuesta:",
                    errorRespuesta.message
                );
            }
        }
    }
};
