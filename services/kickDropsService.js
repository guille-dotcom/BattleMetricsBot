const axios = require("axios");
const cheerio = require("cheerio");
const { EmbedBuilder } = require("discord.js");

const KickDropsMonitor =
    require("../models/KickDropsMonitor");

const StreamerRole =
    require("../models/StreamerRoleSchema");

// ============================================================
// CONFIGURACIÓN
// ============================================================

const KICK_CLIENT_ID =
    process.env.KICK_CLIENT_ID;

const KICK_CLIENT_SECRET =
    process.env.KICK_CLIENT_SECRET;

const KICK_API_URL =
    "https://api.kick.com/public/v2";

const KICK_OAUTH_URL =
    "https://id.kick.com/oauth/token";

const KICK_DROPS_URL =
    "https://kick.facepunch.com/";

const KICK_RUST_URL =
    "https://kick.com/category/rust";

const INTERVALO_KICK =
    60 * 1000;

let kickAppToken = null;
let kickAppTokenExpiresAt = 0;

let kickDropsRevisando = false;
let kickDropsAutomaticosIniciados = false;

let kickRustCategoryId = null;

// ============================================================
// UTILIDADES
// ============================================================

function normalizarTexto(texto) {
    return String(texto || "")
        .replace(/\s+/g, " ")
        .trim();
}

function normalizarLogin(login) {
    return String(login || "")
        .trim()
        .toLowerCase()
        .replace(/^@/, "");
}

function escaparRegExp(texto) {
    return String(texto || "")
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodificarHtml(texto) {
    if (!texto) {
        return "";
    }

    return String(texto)
        .replace(/&amp;/gi, "&")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&#x27;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&#x2F;/gi, "/")
        .replace(/&#47;/gi, "/")
        .replace(/&nbsp;/gi, " ");
}

function limpiarHtml(texto) {
    if (!texto) {
        return "";
    }

    return decodificarHtml(
        String(texto)
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/p>/gi, "\n")
            .replace(/<\/div>/gi, "\n")
            .replace(/<[^>]+>/g, " ")
    );
}

function limpiarNombreStreamer(nombre) {
    if (!nombre) {
        return null;
    }

    const limpio =
        limpiarHtml(nombre)
            .replace(/^@/, "")
            .replace(/\s+/g, " ")
            .trim();

    if (!limpio) {
        return null;
    }

    return limpio;
}

function limpiarUrlImagen(url) {
    if (!url) {
        return null;
    }

    let limpio =
        decodificarHtml(
            String(url).trim()
        );

    limpio = limpio
        .replace(/^["']/, "")
        .replace(/["']$/, "")
        .trim();

    if (
        !/^https?:\/\//i.test(
            limpio
        )
    ) {
        return null;
    }

    return limpio;
}

function esImagenValida(url) {
    return /^https?:\/\//i.test(
        String(url || "")
    );
}

// ============================================================
// TIEMPOS
// ============================================================

function convertirHoras(valor) {
    if (
        valor === null ||
        valor === undefined
    ) {
        return null;
    }

    const texto =
        String(valor)
            .replace(",", ".")
            .trim();

    if (!texto) {
        return null;
    }

    const horasMatch =
        texto.match(
            /([\d.]+)\s*(?:hours?|hrs?|h|horas?)/i
        );

    if (horasMatch) {
        const numero =
            Number(
                horasMatch[1]
            );

        if (
            Number.isFinite(
                numero
            )
        ) {
            return numero;
        }
    }

    const minutosMatch =
        texto.match(
            /([\d.]+)\s*(?:minutes?|mins?|minutos?)/i
        );

    if (minutosMatch) {
        const minutos =
            Number(
                minutosMatch[1]
            );

        if (
            Number.isFinite(
                minutos
            )
        ) {
            return minutos / 60;
        }
    }

    const numero =
        Number(texto);

    if (
        Number.isFinite(numero)
    ) {
        return numero;
    }

    return null;
}

function formatearHoras(horas) {
    if (
        horas === null ||
        horas === undefined
    ) {
        return "Tiempo requerido no disponible";
    }

    const numero =
        Number(horas);

    if (
        !Number.isFinite(numero)
    ) {
        return "Tiempo requerido no disponible";
    }

    const minutosExactos =
        numero * 60;

    if (
        minutosExactos > 0 &&
        minutosExactos < 60
    ) {
        const minutos =
            Math.round(
                minutosExactos
            );

        return minutos === 1
            ? "1 minuto"
            : `${minutos} minutos`;
    }

    if (numero === 1) {
        return "1 hora";
    }

    if (
        Number.isInteger(numero)
    ) {
        return `${numero} horas`;
    }

    return `${Number(
        numero.toFixed(2)
    )} horas`;
}

// ============================================================
// URL STREAMER
// ============================================================

function obtenerUrlStreamerKick(
    login
) {
    const limpio =
        normalizarLogin(login);

    if (!limpio) {
        return null;
    }

    return `https://kick.com/${encodeURIComponent(
        limpio
    )}`;
}

// ============================================================
// TOKEN KICK
// ============================================================

async function obtenerKickAppToken() {
    if (
        kickAppToken &&
        Date.now() <
            kickAppTokenExpiresAt -
                60 * 1000
    ) {
        return kickAppToken;
    }

    if (
        !KICK_CLIENT_ID ||
        !KICK_CLIENT_SECRET
    ) {
        throw new Error(
            "Faltan KICK_CLIENT_ID y/o KICK_CLIENT_SECRET en las variables de entorno."
        );
    }

    try {
        const respuesta =
            await axios.post(
                KICK_OAUTH_URL,
                new URLSearchParams({
                    grant_type:
                        "client_credentials",
                    client_id:
                        KICK_CLIENT_ID,
                    client_secret:
                        KICK_CLIENT_SECRET
                }).toString(),
                {
                    headers: {
                        "Content-Type":
                            "application/x-www-form-urlencoded",
                        Accept:
                            "application/json"
                    },
                    timeout: 30000
                }
            );

        const data =
            respuesta.data || {};

        if (
            !data.access_token
        ) {
            throw new Error(
                "Kick no devolvió access_token."
            );
        }

        kickAppToken =
            data.access_token;

        kickAppTokenExpiresAt =
            Date.now() +
            Number(
                data.expires_in ||
                    3600
            ) *
                1000;

        console.log(
            "[Kick Drops] Access token obtenido correctamente."
        );

        return kickAppToken;
    } catch (error) {
        console.error(
            "[Kick Drops] Error obteniendo App Access Token:",
            error.response?.status ||
                "",
            error.response?.data ||
                error.message
        );

        throw error;
    }
}

// ============================================================
// REQUEST API KICK
// ============================================================

async function kickApiGet(
    url,
    params = {}
) {
    const token =
        await obtenerKickAppToken();

    try {
        const respuesta =
            await axios.get(
                url,
                {
                    params,
                    headers: {
                        Authorization:
                            `Bearer ${token}`,
                        Accept:
                            "application/json"
                    },
                    timeout: 30000
                }
            );

        return respuesta.data;
    } catch (error) {
        if (
            error.response?.status ===
            401
        ) {
            kickAppToken = null;
            kickAppTokenExpiresAt = 0;
        }

        console.error(
            "[Kick Drops] Error API:",
            error.response?.status ||
                "",
            error.response?.data ||
                error.message
        );

        throw error;
    }
}

// ============================================================
// CATEGORÍA RUST
// ============================================================

async function obtenerCategoriaRustKick() {
    if (kickRustCategoryId) {
        return kickRustCategoryId;
    }

    try {
        console.log(
            "[Kick Drops] Buscando categoría Rust en Kick..."
        );

        const respuesta =
            await kickApiGet(
                `${KICK_API_URL}/categories`,
                {
                    name: "Rust",
                    limit: 25
                }
            );

        const categorias =
            Array.isArray(
                respuesta?.data
            )
                ? respuesta.data
                : [];

        const categoria =
            categorias.find(
                (item) => {
                    const nombre =
                        String(
                            item?.name ||
                                ""
                        )
                            .trim()
                            .toLowerCase();

                    const slug =
                        String(
                            item?.slug ||
                                ""
                        )
                            .trim()
                            .toLowerCase();

                    return (
                        nombre === "rust" ||
                        slug === "rust"
                    );
                }
            );

        if (!categoria?.id) {
            throw new Error(
                "No se encontró la categoría Rust en Kick."
            );
        }

        kickRustCategoryId =
            categoria.id;

        console.log(
            `[Kick Drops] Categoría Rust encontrada: ${kickRustCategoryId}`
        );

        return kickRustCategoryId;
    } catch (error) {
        console.error(
            "[Kick Drops] No se pudo obtener la categoría Rust:",
            error.response?.data ||
                error.message
        );

        return null;
    }
}

// ============================================================
// STREAMS RUST
// ============================================================

async function obtenerStreamsRustKick() {
    const categoriaId =
        await obtenerCategoriaRustKick();

    if (!categoriaId) {
        return [];
    }

    try {
        const respuesta =
            await kickApiGet(
                `${KICK_API_URL}/livestreams`,
                {
                    category_id:
                        categoriaId,
                    limit: 100
                }
            );

        return Array.isArray(
            respuesta?.data
        )
            ? respuesta.data
            : [];
    } catch (error) {
        console.error(
            "[Kick Drops] Error obteniendo streams Rust:",
            error.response?.data ||
                error.message
        );

        return [];
    }
}

// ============================================================
// STREAMERS ONLINE EN RUST
// ============================================================

async function obtenerStreamersKickOnline(
    logins = []
) {
    const streams =
        await obtenerStreamsRustKick();

    const buscados =
        new Set(
            logins
                .map(normalizarLogin)
                .filter(Boolean)
        );

    const resultados = [];

    for (
        const stream of streams
    ) {
        const login =
            normalizarLogin(
                stream
                    ?.broadcaster_user
                    ?.username ||
                    stream
                        ?.channel
                        ?.slug ||
                    ""
            );

        if (!login) {
            continue;
        }

        if (
            buscados.size > 0 &&
            !buscados.has(login)
        ) {
            continue;
        }

        resultados.push({
            login,

            username:
                stream
                    ?.broadcaster_user
                    ?.username ||
                stream
                    ?.channel
                    ?.slug ||
                login,

            userId:
                stream
                    ?.broadcaster_user
                    ?.id ||
                null,

            channelId:
                stream
                    ?.channel
                    ?.slug ||
                null,

            titulo:
                stream?.title ||
                "",

            viewerCount:
                Number(
                    stream?.viewer_count ||
                        0
                ),

            thumbnail:
                stream?.thumbnail ||
                null,

            profilePicture:
                stream
                    ?.broadcaster_user
                    ?.profile_picture ||
                null,

            startedAt:
                stream?.started_at ||
                null,

            categoria:
                stream
                    ?.category
                    ?.name ||
                "Rust",

            url:
                obtenerUrlStreamerKick(
                    login
                )
        });
    }

    return resultados;
}

// ============================================================
// STREAMERS CONFIGURADOS
// ============================================================

async function obtenerStreamersKickConfigurados(
    guildId
) {
    if (!guildId) {
        return [];
    }

    try {
        const registros =
            await StreamerRole.find({
                guildId,
                platform: "kick"
            }).lean();

        return registros
            .map(
                (registro) => ({
                    streamerName:
                        registro.streamerName,

                    login:
                        normalizarLogin(
                            registro.streamerName
                        ),

                    roleId:
                        registro.roleId
                })
            )
            .filter(
                (registro) =>
                    registro.login
            );
    } catch (error) {
        console.error(
            "[Kick Drops] Error leyendo streamers Kick configurados:",
            error.message
        );

        return [];
    }
}

// ============================================================
// DESCARGAR PÁGINA DE FACEPUNCH
// ============================================================

async function obtenerHtmlKickDrops() {
    try {
        const respuesta =
            await axios.get(
                KICK_DROPS_URL,
                {
                    headers: {
                        "User-Agent":
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/154 Safari/537.36",

                        Accept:
                            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
                    },

                    timeout: 30000
                }
            );

        return respuesta.data || "";
    } catch (error) {
        console.error(
            "[Kick Drops] Error descargando página de Facepunch:",
            error.message
        );

        return "";
    }
}

// ============================================================
// JSON EMBEBIDO
// ============================================================

function extraerJsonEmbebido(
    html
) {
    const resultados = [];

    if (!html) {
        return resultados;
    }

    /*
     * Solamente consideramos scripts que realmente
     * estén declarados como JSON.
     *
     * Ya NO buscamos cualquier <script> que contenga
     * "campaign", porque eso podía capturar contenido
     * interno de la página.
     */

    const regex =
        /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;

    let match;

    while (
        (match =
            regex.exec(html)) !== null
    ) {
        const contenido =
            match[1]?.trim();

        if (!contenido) {
            continue;
        }

        try {
            const json =
                JSON.parse(
                    decodificarHtml(
                        contenido
                    )
                );

            resultados.push(json);
        } catch {
            // JSON inválido: ignorar.
        }
    }

    return resultados;
}

// ============================================================
// BUSCAR ESTRUCTURAS REALES DE DROP
// ============================================================

function objetoTieneCampoDrop(
    objeto
) {
    if (
        !objeto ||
        typeof objeto !==
            "object" ||
        Array.isArray(objeto)
    ) {
        return false;
    }

    /*
     * Un Drop real necesita una combinación de
     * propiedades que indiquen que es una recompensa.
     *
     * No basta con "name + hours".
     */

    const tieneId =
        Boolean(
            objeto.id ||
            objeto.drop_id ||
            objeto.dropId ||
            objeto.reward_id ||
            objeto.rewardId
        );

    const tieneReward =
        Boolean(
            objeto.reward ||
            objeto.item ||
            objeto.item_id ||
            objeto.itemId ||
            objeto.reward_id ||
            objeto.rewardId
        );

    const tieneWatchTime =
        objeto.hours !==
            undefined ||
        objeto.required_hours !==
            undefined ||
        objeto.requiredHours !==
            undefined ||
        objeto.watch_hours !==
            undefined ||
        objeto.watchHours !==
            undefined ||
        objeto.minutes !==
            undefined ||
        objeto.required_minutes !==
            undefined ||
        objeto.requiredMinutes !==
            undefined;

    const tieneNombre =
        Boolean(
            objeto.name ||
            objeto.display_name ||
            objeto.displayName ||
            objeto.title
        );

    /*
     * La combinación mínima aceptada:
     *
     * 1) ID + nombre + tiempo
     * o
     * 2) reward/item + nombre + tiempo
     *
     * Así evitamos coger textos genéricos de la página.
     */

    return (
        tieneNombre &&
        tieneWatchTime &&
        (tieneId ||
            tieneReward)
    );
}

function buscarObjetosDrop(
    objeto,
    salida = [],
    visitados = new WeakSet()
) {
    if (
        !objeto ||
        typeof objeto !==
            "object"
    ) {
        return salida;
    }

    if (
        !Array.isArray(objeto)
    ) {
        if (
            visitados.has(objeto)
        ) {
            return salida;
        }

        visitados.add(objeto);
    }

    if (
        Array.isArray(objeto)
    ) {
        for (
            const item of objeto
        ) {
            buscarObjetosDrop(
                item,
                salida,
                visitados
            );
        }

        return salida;
    }

    if (
        objetoTieneCampoDrop(
            objeto
        )
    ) {
        salida.push(objeto);
    }

    for (
        const key of Object.keys(
            objeto
        )
    ) {
        const valor =
            objeto[key];

        if (
            valor &&
            typeof valor ===
                "object"
        ) {
            buscarObjetosDrop(
                valor,
                salida,
                visitados
            );
        }
    }

    return salida;
}

// ============================================================
// IMAGEN
// ============================================================

function extraerImagenDeObjeto(
    objeto
) {
    const posibles = [
        objeto?.image,
        objeto?.image_url,
        objeto?.imageUrl,
        objeto?.thumbnail,
        objeto?.thumbnail_url,
        objeto?.thumbnailUrl,
        objeto?.icon,
        objeto?.icon_url,

        objeto?.reward?.image,
        objeto?.reward?.image_url,
        objeto?.reward?.imageUrl,

        objeto?.item?.image,
        objeto?.item?.image_url,
        objeto?.item?.imageUrl
    ];

    for (
        const valor of posibles
    ) {
        const url =
            limpiarUrlImagen(
                valor
            );

        if (
            esImagenValida(url)
        ) {
            return url;
        }
    }

    return null;
}

// ============================================================
// STREAMERS DEL DROP
// ============================================================

function extraerStreamersDeObjeto(
    objeto
) {
    const candidatos = [];

    const posibles = [
        objeto?.streamer,
        objeto?.streamers,
        objeto?.channel,
        objeto?.channels,
        objeto?.creator,
        objeto?.broadcaster,
        objeto?.required_streamer,
        objeto?.requiredStreamer,

        objeto?.reward?.streamer,
        objeto?.reward?.streamers
    ];

    for (
        const valor of posibles
    ) {
        if (
            Array.isArray(valor)
        ) {
            for (
                const item of valor
            ) {
                if (
                    typeof item ===
                    "string"
                ) {
                    candidatos.push(
                        item
                    );
                } else if (
                    item &&
                    typeof item ===
                        "object"
                ) {
                    candidatos.push(
                        item.slug ||
                        item.username ||
                        item.name ||
                        item.login
                    );
                }
            }
        } else if (
            typeof valor ===
            "string"
        ) {
            candidatos.push(
                valor
            );
        } else if (
            valor &&
            typeof valor ===
                "object"
        ) {
            candidatos.push(
                valor.slug ||
                valor.username ||
                valor.name ||
                valor.login
            );
        }
    }

    return [
        ...new Set(
            candidatos
                .map(
                    limpiarNombreStreamer
                )
                .filter(Boolean)
                .map(
                    normalizarLogin
                )
                .filter(Boolean)
        )
    ];
}

// ============================================================
// HORAS
// ============================================================

function extraerHorasDeObjeto(
    objeto
) {
    const posibles = [
        objeto?.hours,
        objeto?.required_hours,
        objeto?.requiredHours,
        objeto?.watch_hours,
        objeto?.watchHours
    ];

    for (
        const valor of posibles
    ) {
        const horas =
            convertirHoras(
                valor
            );

        if (
            horas !== null &&
            horas > 0
        ) {
            return horas;
        }
    }

    const minutos =
        Number(
            objeto?.minutes ??
                objeto?.required_minutes ??
                objeto?.requiredMinutes
        );

    if (
        Number.isFinite(
            minutos
        ) &&
        minutos > 0
    ) {
        return minutos / 60;
    }

    /*
     * También revisamos el reward/item
     * por si el tiempo está anidado.
     */

    const reward =
        objeto?.reward ||
        objeto?.item;

    if (
        reward &&
        typeof reward ===
            "object"
    ) {
        return extraerHorasDeObjeto(
            reward
        );
    }

    return null;
}

// ============================================================
// CONVERTIR DROP
// ============================================================

function convertirObjetoEnDrop(
    objeto,
    indice
) {
    const nombre =
        objeto?.name ||
        objeto?.display_name ||
        objeto?.displayName ||
        objeto?.title ||
        objeto?.reward?.name ||
        objeto?.item?.name ||
        null;

    if (!nombre) {
        return null;
    }

    const horas =
        extraerHorasDeObjeto(
            objeto
        );

    if (
        horas === null ||
        horas <= 0
    ) {
        return null;
    }

    const streamers =
        extraerStreamersDeObjeto(
            objeto
        );

    const imagen =
        extraerImagenDeObjeto(
            objeto
        );

    const id =
        String(
            objeto?.id ||
                objeto?.drop_id ||
                objeto?.dropId ||
                objeto?.reward_id ||
                objeto?.rewardId ||
                objeto?.reward?.id ||
                objeto?.item_id ||
                objeto?.itemId ||
                `${normalizarLogin(
                    nombre
                )}-${indice}`
        );

    return {
        id,

        nombre:
            normalizarTexto(
                decodificarHtml(
                    nombre
                )
            ),

        horas,

        streamer:
            streamers.length > 0
                ? streamers[0]
                : null,

        streamers,

        imagen,

        enlace:
            streamers.length > 0
                ? obtenerUrlStreamerKick(
                      streamers[0]
                  )
                : KICK_RUST_URL,

        streamerEspecifico:
            streamers.length > 0,

        online: false,

        canalesOnline: []
    };
}

// ============================================================
// DROPS DESDE JSON
// ============================================================

function extraerDropsDesdeJson(
    html
) {
    const scripts =
        extraerJsonEmbebido(
            html
        );

    const candidatos = [];

    for (
        const json of scripts
    ) {
        buscarObjetosDrop(
            json,
            candidatos
        );
    }

    const drops = [];

    for (
        let i = 0;
        i < candidatos.length;
        i++
    ) {
        const drop =
            convertirObjetoEnDrop(
                candidatos[i],
                i
            );

        if (!drop) {
            continue;
        }

        /*
         * El nombre no puede ser una frase de la FAQ,
         * una instrucción o una estadística.
         */

        const nombre =
            String(
                drop.nombre || ""
            ).toLowerCase();

        const textoProhibido = [
            "how it works",
            "getting drops",
            "drops metrics",
            "current campaign statistics",
            "frequently asked questions",
            "which streams do i need",
            "is there any way",
            "how long does it take",
            "what are crates used",
            "connect accounts",
            "participating players",
            "drops claimed",
            "getting drops"
        ];

        if (
            textoProhibido.some(
                (texto) =>
                    nombre.includes(
                        texto
                    )
            )
        ) {
            continue;
        }

        drops.push(drop);
    }

    return drops;
}

// ============================================================
// ATRIBUTOS HTML
// ============================================================

function extraerAtributo(
    html,
    atributo
) {
    const patron =
        new RegExp(
            `${escaparRegExp(
                atributo
            )}\\s*=\\s*["']([^"']+)["']`,
            "i"
        );

    const match =
        String(html || "")
            .match(patron);

    return match
        ? decodificarHtml(
              match[1]
          )
        : null;
}

// ============================================================
// FALLBACK HTML
// ============================================================

function extraerDropsDesdeHtml(
    html
) {
    if (!html || typeof html !== "string") {
        return [];
    }

    const $ = cheerio.load(html);
    const resultados = [];
    const tarjetasVistas = new Set();

    const selectoresMedia = [
        "img",
        "picture img",
        "video",
        "video[poster]",
        "video[data-poster]",
        "video source[src]",
        "source[src]",
        "[style*='background-image']",
        "[data-image]",
        "[data-image-url]",
        "[data-thumbnail]",
        "[data-poster]"
    ].join(", ");

    function duraciones(texto) {
        const coincidencias = [
            ...String(texto || "").matchAll(/\b(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|min)\b/gi)
        ];

        return coincidencias.map((match) => {
            const cantidad = Number(match[1].replace(",", "."));
            const unidad = /^(minutes?|mins?|min)$/i.test(match[2]) ? "min" : "h";
            return {
                cantidad,
                unidad,
                horas: unidad === "min" ? cantidad / 60 : cantidad,
                texto: `${cantidad} ${unidad}`
            };
        }).filter((item) => Number.isFinite(item.horas) && item.horas > 0);
    }

    function obtenerImagen(nodo) {
        const candidatos = [
            nodo.attr("poster"),
            nodo.attr("data-poster"),
            nodo.attr("data-thumbnail"),
            nodo.attr("data-image"),
            nodo.attr("data-image-url"),
            nodo.attr("data-src"),
            nodo.attr("poster"),
            nodo.attr("src"),
            nodo.find("img").first().attr("src"),
            nodo.find("img").first().attr("data-src"),
            nodo.find("img").first().attr("data-image"),
            nodo.find("video").first().attr("poster"),
            nodo.find("video").first().attr("data-poster"),
            nodo.find("video source[src]").first().attr("src"),
            nodo.find("source[src]").first().attr("src")
        ];

        for (const candidato of candidatos) {
            const url = limpiarUrlImagen(candidato);
            if (url) return url;
        }

        const srcset =
            nodo.attr("srcset") ||
            nodo.find("img[srcset]").first().attr("srcset") ||
            "";

        if (srcset) {
            const primeraUrl = srcset.split(",")[0].trim().split(/\s+/)[0];
            const url = limpiarUrlImagen(primeraUrl);
            if (url) return url;
        }

        const estilo = nodo.attr("style") || nodo.find("[style]").first().attr("style") || "";
        const match = estilo.match(/url\([\s"']*(https?:\/\/[^\s"')]+)[\s"']*\)/i);
        return match ? limpiarUrlImagen(match[1]) : null;
    }

    function nombreDesdeTarjeta(nodo, texto, duracion) {
        const selectoresNombre = [
            "[data-reward-name]",
            "[data-item-name]",
            "[class*='reward-name']",
            "[class*='item-name']",
            "[class*='drop-name']",
            "h3",
            "h4",
            "h5",
            "strong"
        ];

        for (const selector of selectoresNombre) {
            const elemento = nodo.find(selector).filter((_, el) => {
                const valor = normalizarTexto($(el).attr("data-reward-name") || $(el).attr("data-item-name") || $(el).text());
                return valor && valor.length <= 90;
            }).first();

            if (elemento.length) {
                const valor = normalizarTexto(
                    elemento.attr("data-reward-name") ||
                    elemento.attr("data-item-name") ||
                    elemento.text()
                );
                if (valor && !esTextoGenericoFacepunch(valor)) return valor;
            }
        }

        const lineas = String(texto || "")
            .split(/\n|\r/)
            .map(normalizarTexto)
            .filter(Boolean);

        for (const lineaOriginal of lineas) {
            const linea = lineaOriginal
                .replace(/\b\d+(?:[.,]\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|min)\b/gi, " ")
                .replace(/\b\d[\d,]*\s+claimed\b/gi, " ")
                .replace(/\s+/g, " ")
                .trim();

            if (
                linea &&
                linea.length <= 90 &&
                !esTextoGenericoFacepunch(linea) &&
                !/^(?:\d+\s*)?(?:claimed|available|general drops|streamer drops)$/i.test(linea)
            ) {
                return linea;
            }
        }

        // Último recurso: nombre del archivo de la imagen.
        const imagen = obtenerImagen(nodo);
        if (imagen) {
            try {
                const archivo = decodeURIComponent(new URL(imagen).pathname.split("/").pop() || "");
                const nombre = archivo.replace(/\.(?:png|jpe?g|webp|gif)$/i, "").replace(/[_-]+/g, " ").trim();
                if (nombre && nombre.length <= 90 && !/^(image|thumbnail|preview|default|drop)$/i.test(nombre)) {
                    return nombre;
                }
            } catch {
                // Ignorar URL o nombre de archivo inválido.
            }
        }

        return null;
    }

    function streamersDesdeTarjeta(nodo) {
        const streamers = [];
        const vistos = new Set();

        nodo.find("a[href]").each((_, enlace) => {
            const href = $(enlace).attr("href");
            if (!href) return;

            try {
                const url = new URL(href, KICK_DROPS_URL);
                if (!/(^|\.)kick\.com$/i.test(url.hostname)) return;

                const login = normalizarLogin(url.pathname.split("/").filter(Boolean)[0]);
                if (!login || /^(category|categories|drops|directory|search|videos|clip)$/i.test(login)) return;
                if (vistos.has(login)) return;

                vistos.add(login);
                streamers.push(login);
            } catch {
                // Enlace no válido.
            }
        });

        return streamers;
    }

    // Cada recompensa de Facepunch contiene un tiempo de visualización y
    // una imagen/vídeo. Partimos del nodo más pequeño que contiene el tiempo
    // y ascendemos hasta encontrar la tarjeta completa.
    $("body *").each((_, elemento) => {
        const nodoTiempo = $(elemento);
        const textoTiempo = normalizarTexto(nodoTiempo.text());
        const tiempos = duraciones(textoTiempo);

        if (tiempos.length !== 1) return;
        if (textoTiempo.length > 180) return;

        let tarjeta = null;
        let actual = nodoTiempo;

        for (let nivel = 0; nivel < 14 && actual.length; nivel++) {
            const textoActual = normalizarTexto(actual.text());
            const tiemposActuales = duraciones(textoActual);

            if (
                tiemposActuales.length === 1 &&
                actual.find(selectoresMedia).length > 0
            ) {
                tarjeta = actual;
                break;
            }

            actual = actual.parent();
        }

        if (!tarjeta || !tarjeta.length) return;

        const elementoTarjeta = tarjeta.get(0);
        if (tarjetasVistas.has(elementoTarjeta)) return;
        tarjetasVistas.add(elementoTarjeta);

        const textoTarjeta = tarjeta.text();
        const tiempo = duraciones(textoTarjeta)[0];
        if (!tiempo) return;

        const nombre = nombreDesdeTarjeta(tarjeta, textoTarjeta, tiempo);
        if (!nombre) return;

        const streamers = streamersDesdeTarjeta(tarjeta);
        const imagen = obtenerImagen(tarjeta);
        const idBase = `${normalizarLogin(nombre).replace(/[^a-z0-9_-]/g, "-")}-${tiempo.horas}`;

        resultados.push({
            id: idBase,
            nombre: normalizarTexto(decodificarHtml(nombre)),
            horas: tiempo.horas,
            streamer: streamers[0] || null,
            streamers,
            imagen,
            enlace: streamers.length
                ? obtenerUrlStreamerKick(streamers[0])
                : KICK_RUST_URL,
            streamerEspecifico: streamers.length > 0,
            online: false,
            canalesOnline: []
        });
    });

    // Deduplicar por nombre, tiempo y streamer; el mismo nodo puede aparecer
    // varias veces en árboles DOM con wrappers anidados.
    const unicos = new Map();

    for (const drop of resultados) {
        const clave = [
            normalizarLogin(drop.nombre),
            drop.horas,
            ...(drop.streamers || [])
        ].join("|");

        const existente = unicos.get(clave);
        if (!existente) {
            unicos.set(clave, drop);
        } else if (!existente.imagen && drop.imagen) {
            existente.imagen = drop.imagen;
        }
    }

    const drops = [...unicos.values()];

    if (drops.length) {
        console.log(
            `[Kick Drops] HTML: ${drops.length} recompensa(s) detectada(s): ${drops.map((drop) => `${drop.nombre} (${drop.horas}h)`).join(", ")}`
        );
    }

    return drops;
}

// ============================================================
// CAMPAÑA
// ============================================================

function extraerCampana(
    html
) {
    const resultado = {
        nombre: "Rust Drops en Kick",
        theme: null,
        fechaInicio: null,
        fechaFin: null,
        estado: null
    };

    if (!html) return resultado;

    // Primero intentamos el JSON estructurado cuando Facepunch lo ofrece.
    const scripts = extraerJsonEmbebido(html);

    for (const json of scripts) {
        const encontrados = [];
        buscarObjetosCampana(json, encontrados);

        for (const campana of encontrados) {
            const posibleNombre =
                campana?.name ||
                campana?.campaign_name ||
                campana?.campaignName ||
                campana?.title;

            if (typeof posibleNombre === "string") {
                const limpio = normalizarTexto(decodificarHtml(posibleNombre));
                if (limpio && !esTextoGenericoFacepunch(limpio)) {
                    resultado.nombre = limpio;
                    break;
                }
            }

            resultado.fechaInicio =
                campana?.start_date || campana?.startDate || campana?.starts_at || campana?.startsAt || resultado.fechaInicio;
            resultado.fechaFin =
                campana?.end_date || campana?.endDate || campana?.ends_at || campana?.endsAt || resultado.fechaFin;
        }

        if (resultado.nombre !== "Rust Drops en Kick") break;
    }

    // Facepunch también publica el nombre, estado y fechas como HTML visible.
    const $ = cheerio.load(html);
    const encabezados = $("h1, h2, h3, h4, [role='heading']")
        .toArray()
        .map((elemento) => normalizarTexto($(elemento).text()))
        .filter(Boolean);

    const nombreCampana = encabezados.find((texto) =>
        /\b(?:Rust|Kick)\b/i.test(texto) &&
        !/^(?:kick drops|drops on kick|general drops|streamer drops|frequently asked questions)$/i.test(texto)
    );

    if (nombreCampana && resultado.nombre === "Rust Drops en Kick") {
        resultado.nombre = nombreCampana;
    }

    const textoCompleto = normalizarTexto($("body").text());

    if (/\bUpcoming\b/i.test(textoCompleto)) {
        resultado.estado = "Próximamente";
    } else if (/\bLive\s*Now\b/i.test(textoCompleto) || /\bLive\b/i.test(textoCompleto)) {
        resultado.estado = "En curso";
    }

    const rango = textoCompleto.match(
        /([A-Z][a-z]+\s+\d{1,2},\s*\d{4}\s+at\s+\d{1,2}:\d{2}\s*[AP]M\s*UTC)\s*[-–—]\s*([A-Z][a-z]+\s+\d{1,2},\s*\d{4}\s+at\s+\d{1,2}:\d{2}\s*[AP]M\s*UTC)/i
    );

    function parsearFechaFacepunch(valor) {
        if (!valor) return null;
        const normalizado = valor.replace(/\s+at\s+/i, " ").replace(/\s+UTC$/i, " UTC");
        const fecha = new Date(normalizado);
        return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString();
    }

    if (rango) {
        resultado.fechaInicio = parsearFechaFacepunch(rango[1]) || resultado.fechaInicio;
        resultado.fechaFin = parsearFechaFacepunch(rango[2]) || resultado.fechaFin;
    }

    return resultado;
}

function buscarObjetosCampana(
    objeto,
    salida = [],
    visitados = new WeakSet()
) {
    if (
        !objeto ||
        typeof objeto !==
            "object"
    ) {
        return salida;
    }

    if (
        !Array.isArray(objeto)
    ) {
        if (
            visitados.has(objeto)
        ) {
            return salida;
        }

        visitados.add(objeto);
    }

    if (
        Array.isArray(objeto)
    ) {
        for (
            const item of objeto
        ) {
            buscarObjetosCampana(
                item,
                salida,
                visitados
            );
        }

        return salida;
    }

    const keys =
        Object.keys(objeto);

    const pareceCampana =
        keys.some((key) =>
            [
                "campaign_id",
                "campaignId",
                "campaign_name",
                "campaignName",
                "start_date",
                "startDate",
                "end_date",
                "endDate"
            ].includes(key)
        );

    if (pareceCampana) {
        salida.push(objeto);
    }

    for (
        const key of keys
    ) {
        const valor =
            objeto[key];

        if (
            valor &&
            typeof valor ===
                "object"
        ) {
            buscarObjetosCampana(
                valor,
                salida,
                visitados
            );
        }
    }

    return salida;
}

function esTextoGenericoFacepunch(
    texto
) {
    const valor =
        String(texto || "")
            .trim()
            .toLowerCase();

    const prohibidos = [
        "drops on kick",
        "getting drops",
        "how it works",
        "drops metrics",
        "current campaign statistics",
        "frequently asked questions",
        "connect accounts",
        "rust | kick drops",
        "kick drops"
    ];

    return prohibidos.some(
        (frase) =>
            valor === frase ||
            valor.includes(frase)
    );
}

// ============================================================
// CAMPAIGN KEY
// ============================================================

function crearCampaignKey(
    campana,
    drops
) {
    // La identidad de una campaña no debe depender de los Drops
    // detectados en cada consulta: el parser puede variar su orden
    // o los datos disponibles mientras la campaña está Upcoming.
    // Usamos únicamente los datos estables de la campaña.
    const identidad = {
        nombre: normalizarTexto(
            campana?.nombre || "Rust Drops en Kick"
        ).toLowerCase(),

        theme: normalizarTexto(
            campana?.theme || ""
        ).toLowerCase(),

        fechaInicio: campana?.fechaInicio || null,

        fechaFin: campana?.fechaFin || null
    };

    const contenido = JSON.stringify(identidad);

    let hash = 0;

    for (let i = 0; i < contenido.length; i++) {
        hash = (hash << 5) - hash + contenido.charCodeAt(i);
        hash |= 0;
    }

    return `kick-${Math.abs(hash)}`;
}
// ============================================================
// OBTENER DROPS KICK
// ============================================================

async function obtenerDropsKick() {
    const html =
        await obtenerHtmlKickDrops();

    if (!html) {
        return {
            campaignKey: null,

            campaignName:
                "Rust Drops en Kick",

            campaignTheme: null,

            fechaInicio: null,

            fechaFin: null,

            campaignStatus: null,

            drops: []
        };
    }

    /*
     * Primero se intenta obtener recompensas desde JSON estructurado.
     * Si Facepunch entrega la campaña renderizada en tarjetas HTML,
     * se utiliza el parser DOM como alternativa.
     */

    let drops =
        extraerDropsDesdeJson(
            html
        );

    // La página oficial de Kick entrega actualmente las recompensas
    // renderizadas en HTML (incluidas campañas Upcoming). Si el JSON
    // embebido no contiene las tarjetas, usamos el parser DOM.
    if (!drops.length) {
        drops = extraerDropsDesdeHtml(html);
    }

    /*
     * Eliminar duplicados.
     */

    const vistos =
        new Set();

    drops =
        drops.filter(
            (drop) => {
                const key =
                    [
                        String(
                            drop.id || ""
                        ),

                        normalizarLogin(
                            drop.nombre
                        ),

                        drop.horas,

                        ...(drop.streamers ||
                            [])
                    ].join("|");

                if (
                    vistos.has(key)
                ) {
                    return false;
                }

                vistos.add(key);

                return true;
            }
        );

    const campana =
        extraerCampana(
            html
        );

    /*
     * Si no hay Drops reales, NO hay campaña
     * publicable aunque la página tenga estadísticas.
     */

    if (
        drops.length === 0
    ) {
        console.log(
            "[Kick Drops] Facepunch no muestra una campaña activa."
        );

        return {
            campaignKey: null,

            campaignName:
                "Rust Drops en Kick",

            campaignTheme: null,

            fechaInicio: null,

            fechaFin: null,

            campaignStatus: campana.estado || null,

            drops: []
        };
    }

    const campaignKey =
        crearCampaignKey(
            campana,
            drops
        );

    console.log(
        `[Kick Drops] ${drops.length} Drop(s) reales detectados.`
    );

    return {
        campaignKey,

        campaignName:
            campana.nombre,

        campaignTheme:
            campana.theme,

        fechaInicio:
            campana.fechaInicio,

        fechaFin:
            campana.fechaFin,

        campaignStatus:
            campana.estado || null,

        drops
    };
}

// ============================================================
// ESTADO ONLINE
// ============================================================

async function actualizarEstadoDrops(
    datos
) {
    if (
        !datos?.drops?.length
    ) {
        return datos;
    }

    const todosLosStreamers =
        [
            ...new Set(
                datos.drops.flatMap(
                    (drop) =>
                        drop.streamers ||
                        []
                )
            )
        ];

    if (
        todosLosStreamers.length ===
        0
    ) {
        return datos;
    }

    const streams =
        await obtenerStreamersKickOnline(
            todosLosStreamers
        );

    const onlineMap =
        new Map(
            streams.map(
                (stream) => [
                    normalizarLogin(
                        stream.login
                    ),
                    stream
                ]
            )
        );

    for (
        const drop of datos.drops
    ) {
        const streamers =
            drop.streamers || [];

        const canalesOnline =
            streamers.filter(
                (login) =>
                    onlineMap.has(
                        normalizarLogin(
                            login
                        )
                    )
            );

        drop.canalesOnline =
            canalesOnline;

        drop.online =
            canalesOnline.length >
            0;
    }

    return datos;
}

// ============================================================
// EMBED
// ============================================================

function crearEmbedKickDrop(
    drop,
    datos
) {
    const color =
        drop.streamerEspecifico
            ? 0x53fc18
            : 0x9146ff;

    const embed =
        new EmbedBuilder()
            .setColor(color)

            .setTitle(
                `🎯 ${
                    drop.nombre ||
                    "Drop de Rust"
                }`
            )

            .setURL(
                drop.enlace ||
                    KICK_DROPS_URL
            )

            .setDescription(
                drop.horas !== null &&
                drop.horas !== undefined
                    ? `⏱️ **${formatearHoras(
                          drop.horas
                      )}**`
                    : "⏱️ Tiempo requerido no disponible"
            );

    if (
        drop.streamers?.length
    ) {
        const nombres =
            drop.streamers
                .map(
                    (login) => {
                        const online =
                            drop.canalesOnline?.includes(
                                login
                            );

                        const url =
                            obtenerUrlStreamerKick(
                                login
                            );

                        return online
                            ? `🟢 [${login}](${url})`
                            : `⚫ [${login}](${url})`;
                    }
                )
                .join("\n");

        embed.addFields({
            name:
                "🎥 Streamer requerido",

            value:
                nombres ||
                "No disponible",

            inline: false
        });
    } else {
        embed.addFields({
            name:
                "📺 Dónde conseguirlo",

            value:
                `[Todos los streams de Rust con Drops Enabled](${KICK_RUST_URL})`,

            inline: false
        });
    }

    if (
        esImagenValida(
            drop.imagen
        )
    ) {
        embed.setImage(
            drop.imagen
        );
    }

    const cantidadOnline =
        drop.canalesOnline?.length ||
        0;

    embed.addFields({
        name:
            "📡 Estado",

        value:
            cantidadOnline > 0
                ? `🟢 ${cantidadOnline} streamer(s) online en Rust`
                : "⚫ Ningún streamer específico online",

        inline: false
    });

    embed.setFooter({
        text:
            "RustLogix • Kick Drops"
    });

    return embed;
}

// ============================================================
// EMBEDS
// ============================================================

function crearEmbedsKickDrops(
    datos
) {
    if (
        !datos?.drops?.length
    ) {
        return [];
    }

    return datos.drops.map(
        (drop) =>
            crearEmbedKickDrop(
                drop,
                datos
            )
    );
}

function crearGruposMensajesKickDrops(
    datos
) {
    const embeds =
        crearEmbedsKickDrops(
            datos
        );

    const grupos = [];

    for (
        let i = 0;
        i < embeds.length;
        i += 10
    ) {
        grupos.push(
            embeds.slice(
                i,
                i + 10
            )
        );
    }

    return grupos;
}

// ============================================================
// CAMBIOS ONLINE
// ============================================================

function estadosOnlineCambiarion(
    anteriores = [],
    nuevos = []
) {
    const anteriorMap =
        new Map(
            anteriores.map(
                (drop) => [
                    drop.id,
                    Boolean(
                        drop.online
                    )
                ]
            )
        );

    const cambios = [];

    for (
        const drop of nuevos
    ) {
        const anterior =
            anteriorMap.get(
                drop.id
            );

        const actual =
            Boolean(
                drop.online
            );

        if (
            anterior !== undefined &&
            anterior !== actual
        ) {
            cambios.push({
                drop,
                anterior,
                actual
            });
        }
    }

    return cambios;
}

// ============================================================
// AVISO STREAMER ONLINE
// ============================================================

async function enviarAvisoStreamerOnlineKick(
    channel,
    streams
) {
    if (
        !channel ||
        !streams?.length
    ) {
        return;
    }

    const lineas =
        streams.map(
            (stream) => {
                const viewers =
                    Number(
                        stream.viewerCount ||
                            0
                    );

                return (
                    `🟢 **${stream.username}** está **ONLINE EN RUST en Kick** — ${viewers} espectador(es)\n` +
                    `🔗 ${stream.url}`
                );
            }
        );

    await channel.send({
        content:
            `🎥 **Streamer de Rust online en Kick**\n\n${lineas.join(
                "\n\n"
            )}`
    });
}

// ============================================================
// PUBLICAR DROPS
// ============================================================

async function publicarKickDropsEnCanal(
    channel,
    datos,
    opciones = {}
) {
    if (!channel) {
        throw new Error(
            "Canal de Discord no válido."
        );
    }

    if (
        !datos ||
        !Array.isArray(
            datos.drops
        ) ||
        datos.drops.length === 0
    ) {
        return null;
    }

    const guildId =
        channel.guild?.id;

    if (!guildId) {
        throw new Error(
            "El canal no pertenece a un servidor."
        );
    }

    let monitor =
        await KickDropsMonitor.findOne(
            {
                guildId,
                channelId:
                    channel.id
            }
        );

    const grupos =
        crearGruposMensajesKickDrops(
            datos
        );

    const mensajesExistentes =
        [];

    if (
        monitor?.messageIds?.length
    ) {
        for (
            const messageId of
                monitor.messageIds
        ) {
            try {
                const mensaje =
                    await channel.messages.fetch(
                        messageId
                    );

                if (mensaje) {
                    mensajesExistentes.push(
                        mensaje
                    );
                }
            } catch {
                // Mensaje eliminado.
            }
        }
    }

    const mismaCampana =
        monitor &&
        monitor.campaignKey ===
            datos.campaignKey;

    if (
        mismaCampana &&
        mensajesExistentes.length ===
            grupos.length
    ) {
        const nuevosIds = [];

        for (
            let i = 0;
            i < grupos.length;
            i++
        ) {
            const mensaje =
                mensajesExistentes[i];

            await mensaje.edit({
                embeds:
                    grupos[i]
            });

            nuevosIds.push(
                mensaje.id
            );
        }

        monitor.messageIds =
            nuevosIds;

        monitor.campaignName =
            datos.campaignName;

        monitor.campaignTheme =
            datos.campaignTheme;

        monitor.fechaInicio =
            datos.fechaInicio;

        monitor.fechaFin =
            datos.fechaFin;

        monitor.drops =
            datos.drops;

        monitor.ultimaRevision =
            new Date();

        monitor.active =
            true;

        await monitor.save();

        return monitor;
    }

    for (
        const mensaje of
            mensajesExistentes
    ) {
        try {
            await mensaje.delete();
        } catch {
            // Ya eliminado.
        }
    }

    const nuevosMensajes =
        [];

    for (
        const embeds of grupos
    ) {
        const mensaje =
            await channel.send({
                embeds
            });

        nuevosMensajes.push(
            mensaje.id
        );
    }

    if (!monitor) {
        monitor =
            new KickDropsMonitor({
                guildId,
                channelId:
                    channel.id
            });
    }

    monitor.messageIds =
        nuevosMensajes;

    monitor.campaignKey =
        datos.campaignKey;

    monitor.campaignName =
        datos.campaignName;

    monitor.campaignTheme =
        datos.campaignTheme;

    monitor.fechaInicio =
        datos.fechaInicio;

    monitor.fechaFin =
        datos.fechaFin;

    monitor.drops =
        datos.drops;

    monitor.ultimaRevision =
        new Date();

    monitor.active =
        true;

    if (
        opciones.creadoPor
    ) {
        monitor.creadoPor =
            opciones.creadoPor;
    }

    if (
        opciones.notificacionesStreamer !==
        undefined
    ) {
        monitor.notificacionesStreamer =
            opciones.notificacionesStreamer;
    }

    await monitor.save();

    return monitor;
}

// ============================================================
// EDITAR MONITOR
// ============================================================

async function editarMensajesMonitorKick(
    channel,
    monitor,
    datos
) {
    if (
        !channel ||
        !monitor?.messageIds?.length
    ) {
        return;
    }

    const grupos =
        crearGruposMensajesKickDrops(
            datos
        );

    if (
        monitor.messageIds.length !==
        grupos.length
    ) {
        return;
    }

    /*
     * Discord no permite aplicar SUPPRESS_NOTIFICATIONS
     * al editar un mensaje existente. Por eso no editamos
     * el embed cuando el único cambio es el contador
     * "Upcoming" (33, 32, 31 minutos, etc.).
     *
     * El contador queda con el último valor publicado.
     * Los cambios importantes del Drop (streamers online,
     * recompensas, imágenes o estado) sí actualizan el embed.
     * Los avisos de streamers online siguen enviándose aparte.
     */
    function normalizarEmbedParaComparacion(embed) {
        const json =
            typeof embed?.toJSON === "function"
                ? embed.toJSON()
                : { ...embed };

        if (json.description) {
            json.description =
                String(json.description).replace(
                    /⏱️\s*\*\*[^*]+\*\*/g,
                    "⏱️ **[contador]**"
                );
        }

        return JSON.stringify(json);
    }

    for (
        let i = 0;
        i < grupos.length;
        i++
    ) {
        try {
            const mensaje =
                await channel.messages.fetch(
                    monitor.messageIds[i]
                );

            const embedsActuales =
                mensaje.embeds || [];

            const embedsNuevos =
                grupos[i] || [];

            const mismoContenidoSinContador =
                embedsActuales.length ===
                    embedsNuevos.length &&
                embedsActuales.every(
                    (embedActual, indice) =>
                        normalizarEmbedParaComparacion(
                            embedActual
                        ) ===
                        normalizarEmbedParaComparacion(
                            embedsNuevos[indice]
                        )
                );

            if (mismoContenidoSinContador) {
                continue;
            }

            await mensaje.edit({
                embeds: embedsNuevos
            });
        } catch (error) {
            console.error(
                "[Kick Drops] Error editando mensaje:",
                error.message
            );
        }
    }
}

// ============================================================
// ELIMINAR MONITOR
// ============================================================

async function eliminarMensajesMonitorKick(
    channel,
    monitor
) {
    if (!monitor) {
        return;
    }

    for (
        const messageId of
            monitor.messageIds || []
    ) {
        try {
            const mensaje =
                await channel.messages.fetch(
                    messageId
                );

            await mensaje.delete();
        } catch {
            // Ya eliminado.
        }
    }

    await KickDropsMonitor.deleteOne({
        _id: monitor._id
    });
}

// ============================================================
// REVISIÓN AUTOMÁTICA
// ============================================================

async function revisarKickDropsAutomaticos(
    client
) {
    if (kickDropsRevisando) {
        return;
    }

    kickDropsRevisando = true;

    try {
        const monitores =
            await KickDropsMonitor.find({
                active: true
            });

        if (!monitores.length) {
            return;
        }

        const datosBase =
            await obtenerDropsKick();

        if (
            !datosBase?.drops?.length
        ) {
            console.log(
                "[Kick Drops] No hay campaña activa. No se publica ningún Drop."
            );

            return;
        }

        const datos =
            await actualizarEstadoDrops(
                datosBase
            );

        for (
            const monitor of monitores
        ) {
            try {
                const guild =
                    await client.guilds.fetch(
                        monitor.guildId
                    );

                if (!guild) {
                    continue;
                }

                const channel =
                    await guild.channels.fetch(
                        monitor.channelId
                    );

                if (!channel) {
                    continue;
                }

                if (
                    monitor.campaignKey !==
                    datos.campaignKey
                ) {
                    await publicarKickDropsEnCanal(
                        channel,
                        datos
                    );

                    continue;
                }

                const cambios =
                    estadosOnlineCambiarion(
                        monitor.drops ||
                            [],
                        datos.drops ||
                            []
                    );

                const streamersOnline =
                    [];

                for (
                    const cambio of
                        cambios
                    ) {
                        if (
                            cambio.actual &&
                            cambio.drop
                                .streamers
                                ?.length
                        ) {
                            const streams =
                                await obtenerStreamersKickOnline(
                                    cambio
                                        .drop
                                        .streamers
                                );

                            streamersOnline.push(
                                ...streams
                            );
                        }
                    }

                await editarMensajesMonitorKick(
                    channel,
                    monitor,
                    datos
                );

                if (
                    monitor.notificacionesStreamer !==
                        false &&
                    streamersOnline.length
                ) {
                    const unicos =
                        [
                            ...new Map(
                                streamersOnline.map(
                                    (
                                        stream
                                    ) => [
                                        normalizarLogin(
                                            stream.login
                                        ),
                                        stream
                                    ]
                                )
                            ).values()
                        ];

                    await enviarAvisoStreamerOnlineKick(
                        channel,
                        unicos
                    );
                }

                monitor.drops =
                    datos.drops;

                monitor.campaignName =
                    datos.campaignName;

                monitor.campaignTheme =
                    datos.campaignTheme;

                monitor.fechaInicio =
                    datos.fechaInicio;

                monitor.fechaFin =
                    datos.fechaFin;

                monitor.ultimaRevision =
                    new Date();

                await monitor.save();
            } catch (error) {
                console.error(
                    `[Kick Drops] Error revisando monitor ${monitor._id}:`,
                    error.message
                );
            }
        }
    } catch (error) {
        console.error(
            "[Kick Drops] Error en revisión automática:",
            error.message
        );
    } finally {
        kickDropsRevisando = false;
    }
}

// ============================================================
// INICIAR AUTOMÁTICO
// ============================================================

function iniciarKickDropsAutomaticos(
    client
) {
    if (
        kickDropsAutomaticosIniciados
    ) {
        return;
    }

    kickDropsAutomaticosIniciados =
        true;

    console.log(
        "[Kick Drops] Monitor automático iniciado."
    );

    setTimeout(() => {
        revisarKickDropsAutomaticos(
            client
        ).catch((error) => {
            console.error(
                "[Kick Drops] Error en primera revisión:",
                error.message
            );
        });
    }, 5000);

    setInterval(() => {
        revisarKickDropsAutomaticos(
            client
        ).catch((error) => {
            console.error(
                "[Kick Drops] Error en revisión automática:",
                error.message
            );
        });
    }, INTERVALO_KICK);
}

// ============================================================
// PUBLICACIÓN MANUAL
// ============================================================

async function publicarRustDropsKick(
    channel,
    opciones = {}
) {
    const datos =
        await obtenerDropsKick();

    if (
        !datos?.drops?.length
    ) {
        console.log(
            "[Kick Drops] No hay Drops activos para publicar."
        );

        return null;
    }

    const datosConEstado =
        await actualizarEstadoDrops(
            datos
        );

    return publicarKickDropsEnCanal(
        channel,
        datosConEstado,
        opciones
    );
}

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
    obtenerKickAppToken,

    obtenerCategoriaRustKick,

    obtenerStreamsRustKick,

    obtenerStreamersKickOnline,

    obtenerStreamersKickConfigurados,

    obtenerDropsKick,

    actualizarEstadoDrops,

    crearEmbedKickDrop,

    crearEmbedsKickDrops,

    crearGruposMensajesKickDrops,

    publicarKickDropsEnCanal,

    publicarRustDropsKick,

    editarMensajesMonitorKick,

    eliminarMensajesMonitorKick,

    revisarKickDropsAutomaticos,

    iniciarKickDropsAutomaticos
};