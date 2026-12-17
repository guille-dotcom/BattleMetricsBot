
// ============================================================
// RUSTLOGIX - TWITCH DROPS SERVICE
// Fuente oficial: https://twitch.facepunch.com/
// ============================================================

const axios = require("axios");
const cheerio = require("cheerio");
const { EmbedBuilder } = require("discord.js");
const RustDropsMonitor = require("../models/RustDropsMonitor");
const { iniciarVigilanciaStreamers } = require("./twitchStreamerDropWatcher");

const FACEPUNCH_URL = "https://twitch.facepunch.com/";
const INTERVALO_REVISION = 60 * 1000;
const ZONA_HORARIA = "America/Santiago";

let cliente = null;
let temporizadorIniciado = false;
let revisando = false;

// ============================================================
// UTILIDADES
// ============================================================

function limpiarTexto(texto) {
    return String(texto ?? "")
        .replace(/\u00a0/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function escaparMarkdown(texto) {
    return String(texto ?? "").replace(
        /([\\`*_{}\[\]()#+\-.!|>~])/g,
        "\\$1"
    );
}

function convertirUrl(url) {
    if (!url) return null;

    try {
        const resultado = new URL(
            String(url).trim().replace(/^["']|["']$/g, ""),
            FACEPUNCH_URL
        );

        return ["http:", "https:"].includes(resultado.protocol)
            ? resultado.href
            : null;
    } catch {
        return null;
    }
}

function esImagenValida(url) {
    if (!url || !/^https?:\/\//i.test(url)) return false;

    if (
        /static-cdn\.jtvnw\.net/i.test(url) ||
        /jtv_user_pictures/i.test(url) ||
        /profile_image/i.test(url) ||
        /discord\.com\/assets\//i.test(url)
    ) {
        return false;
    }

    return !/\.(svg|mp4|webm)(?:[?#].*)?$/i.test(url);
}

function obtenerUrlMedia($, elemento) {
    const nodo = $(elemento);

    const candidatos = [
        nodo.attr("poster"),
        nodo.attr("data-poster"),
        nodo.attr("data-thumbnail"),
        nodo.attr("data-image"),
        nodo.attr("data-image-url"),
        nodo.attr("data-src"),
        nodo.attr("data-original"),
        nodo.attr("data-lazy-src"),
        nodo.attr("src"),
        nodo.attr("content"),
        nodo.find("img").first().attr("src"),
        nodo.find("img").first().attr("data-src"),
        nodo.find("img").first().attr("data-original"),
        nodo.find("video").first().attr("poster")
    ];

    for (const candidato of candidatos) {
        const url = convertirUrl(candidato);
        if (esImagenValida(url)) return url;
    }

    const estilo =
        nodo.attr("style") ||
        nodo.find("[style]").first().attr("style");

    if (estilo) {
        for (const coincidencia of estilo.matchAll(
            /url\(\s*(['"]?)(.*?)\1\s*\)/gi
        )) {
            const url = convertirUrl(coincidencia[2]);
            if (esImagenValida(url)) return url;
        }
    }

    return null;
}

function obtenerImagenTarjeta($, tarjeta) {
    const selectores = [
        "img",
        "picture img",
        "video[poster]",
        "video[data-poster]",
        "[style*='background-image']",
        "[data-image]",
        "[data-image-url]",
        "[data-thumbnail]",
        "[data-poster]"
    ].join(", ");

    let imagen = null;

    if (tarjeta.is(selectores)) {
        const url = obtenerUrlMedia($, tarjeta.get(0));
        if (url && esImagenValida(url)) imagen = url;
    }

    tarjeta.find(selectores).each((_, elemento) => {
        if (imagen) return;

        const url = obtenerUrlMedia($, elemento);
        if (url && esImagenValida(url)) imagen = url;
    });

    return imagen;
}

// ============================================================
// FECHAS Y HORA LOCAL DE CHILE
// ============================================================

function formatearFechaChile(fecha) {
    if (!fecha) return null;

    const valor = new Date(fecha);
    if (Number.isNaN(valor.getTime())) return null;

    const texto = new Intl.DateTimeFormat("es-CL", {
        timeZone: ZONA_HORARIA,
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).format(valor);

    return `${texto} (hora de Chile)`;
}

function formatearRangoFechas(datos) {
    const inicio = formatearFechaChile(datos.inicioCampana);
    const fin = formatearFechaChile(datos.finCampana);

    if (inicio && fin) {
        return `Inicio: ${inicio}\nTérmino: ${fin}`;
    }

    return datos.fechas || null;
}

// ============================================================
// DURACIÓN DE LAS RECOMPENSAS
// ============================================================

function extraerDuracion(texto) {
    const valor = limpiarTexto(texto);
    if (!valor) return null;

    let coincidencia = valor.match(
        /^(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)$/i
    );

    if (coincidencia) {
        const cantidad = Number(coincidencia[1]);
        const unidad = /^(minutes?|mins?)$/i.test(coincidencia[2])
            ? "min"
            : "h";

        return {
            cantidad,
            unidad,
            texto: `${cantidad} ${unidad}`
        };
    }

    coincidencia = valor.match(
        /\b(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/i
    );

    if (coincidencia) {
        const cantidad = Number(coincidencia[1]);
        const unidad = /^(minutes?|mins?)$/i.test(coincidencia[2])
            ? "min"
            : "h";

        return {
            cantidad,
            unidad,
            texto: `${cantidad} ${unidad}`
        };
    }

    coincidencia = valor.match(
        /(?:^|\b)(?:(\d+(?:\.\d+)?)\s*h(?:ours?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?)?)?)?(?:\b|$)/i
    );

    if (
        coincidencia &&
        (coincidencia[1] !== undefined || coincidencia[2] !== undefined)
    ) {
        const horas = Number(coincidencia[1] || 0);
        const minutos = Number(coincidencia[2] || 0);

        if (horas > 0 && minutos > 0) {
            return {
                cantidad: horas * 60 + minutos,
                unidad: "min",
                texto: `${horas} h ${minutos} min`
            };
        }

        if (horas > 0) {
            return { cantidad: horas, unidad: "h", texto: `${horas} h` };
        }

        if (minutos > 0) {
            return {
                cantidad: minutos,
                unidad: "min",
                texto: `${minutos} min`
            };
        }
    }

    return null;
}

function extraerDuracionesEnTexto(texto) {
    const valor = limpiarTexto(texto);
    const resultados = [];

    const expresiones = [
        /\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?)\b/gi,
        /\b\d+(?:\.\d+)?\s*[hm]\b/gi
    ];

    for (const expresion of expresiones) {
        for (const coincidencia of valor.matchAll(expresion)) {
            const duracion = extraerDuracion(coincidencia[0]);
            if (duracion) resultados.push(duracion);
        }
    }

    return resultados;
}

function obtenerTextoSinDuracion(texto) {
    return limpiarTexto(texto)
        .replace(
            /\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?)\b/gi,
            " "
        )
        .replace(/\b\d+(?:\.\d+)?\s*[hm]\b/gi, " ")
        .replace(
            /\b(?:Sort by|Online|Random|General Drops|Streamer Drops)\b/gi,
            " "
        )
        .replace(/\s+/g, " ")
        .trim();
}

function esDropSinRevelar(texto) {
    return (
        /\bcoming\s+soon\b/i.test(texto) ||
        /\bvery\s+soon\b/i.test(texto) ||
        /\bto\s+be\s+announced\b/i.test(texto) ||
        /\bto\s+be\s+revealed\b/i.test(texto) ||
        /\bunknown\s+reward\b/i.test(texto) ||
        /\bpr[oó]ximamente\b/i.test(texto) ||
        /\bpor\s+revelar\b/i.test(texto) ||
        /\bpor\s+anunciar\b/i.test(texto)
    );
}

// ============================================================
// DETECCIÓN DE SECCIONES
// ============================================================

function buscarEncabezado($, expresion) {
    let encontrado = null;

    $("h1, h2, h3, h4, [role='heading']").each((_, elemento) => {
        if (encontrado) return;

        if (expresion.test(limpiarTexto($(elemento).text()))) {
            encontrado = elemento;
        }
    });

    return encontrado;
}

function obtenerOrden(elemento) {
    return elemento && Number.isFinite(elemento.__dropsOrder)
        ? elemento.__dropsOrder
        : -1;
}

function tieneMediosDeImagen($, elemento) {
    return $(elemento).find([
        "img",
        "picture",
        "video[poster]",
        "video[data-poster]",
        "[style*='background-image']",
        "[data-image]",
        "[data-image-url]",
        "[data-thumbnail]",
        "[data-poster]"
    ].join(", ")).length > 0;
}

function encontrarTarjeta($, nodo, duracionObjetivo) {
    let actual = $(nodo);
    let mejorTarjeta = null;

    for (let nivel = 0; nivel < 18; nivel++) {
        if (!actual || !actual.length) break;

        const duraciones = extraerDuracionesEnTexto(actual.text());
        const tieneImagen = tieneMediosDeImagen($, actual);

        if (
            tieneImagen &&
            duraciones.length === 1 &&
            (!duracionObjetivo ||
                duraciones[0].texto === duracionObjetivo.texto)
        ) {
            mejorTarjeta = actual;
        } else if (mejorTarjeta) {
            break;
        }

        actual = actual.parent();
    }

    return mejorTarjeta;
}

function obtenerEnlacesTwitch($, tarjeta) {
    const resultados = [];
    const vistos = new Set();

    tarjeta.find("a[href]").each((_, enlace) => {
        const href = convertirUrl($(enlace).attr("href"));
        if (!href) return;

        try {
            const url = new URL(href);
            if (!/(^|\.)twitch\.tv$/i.test(url.hostname)) return;

            const canal = url.pathname.split("/").filter(Boolean)[0];

            if (
                !canal ||
                /^(directory|downloads|settings|videos|p|search)$/i.test(canal)
            ) {
                return;
            }

            const urlCanal = `https://www.twitch.tv/${canal}`;
            const clave = urlCanal.toLowerCase();

            if (vistos.has(clave)) return;
            vistos.add(clave);

            resultados.push({
                nombre: limpiarTexto($(enlace).text()) || canal,
                url: urlCanal
            });
        } catch {
            return;
        }
    });

    return resultados;
}

function obtenerEnlaceStreamer($, tarjeta) {
    return obtenerEnlacesTwitch($, tarjeta)[0] || null;
}

function normalizarNombreRecompensa(nombre) {
    return limpiarTexto(nombre)
        .replace(/^image:\s*/i, "")
        .replace(/^TwitchRivals\s*[:\-]?\s*/i, "")
        .replace(/^Team\s+[^:–—-]+\s*[:–—-]\s*/i, "")
        .replace(/\.(jpg|jpeg|png|webp)$/i, "")
        .replace(/[_-]+/g, " ")
        .trim();
}

// ============================================================
// NOMBRE DE LA RECOMPENSA
// ============================================================

function obtenerNombreRecompensa($, tarjeta, textoOriginal) {
    const selectores = [
        "[data-reward-name]",
        "[data-item-name]",
        ".drop-type",
        ".drop-box-footer .drop-type",
        "[class*='reward-name']",
        "[class*='item-name']",
        "[class*='drop-type']"
    ];

    const nombreValido = valor => {
        const limpio = normalizarNombreRecompensa(valor);

        if (!limpio || limpio.length > 65) return null;

        if (
            /^Team\s+/i.test(limpio) ||
            /^(watch|watching|available|getting|drops|hours?|minutes?|twitchrivals)$/i.test(limpio) ||
            /^(sort by|online random|coming soon|very soon|upcoming|live now)$/i.test(limpio) ||
            /twitch\.tv/i.test(limpio)
        ) {
            return null;
        }

        return limpio;
    };

    // Prioridad: atributos específicos y selectores de recompensa.
    for (const selector of selectores) {
        const nodos = tarjeta.find(selector).toArray();

        for (const elemento of nodos) {
            const nodo = $(elemento);

            const candidatos = [
                nodo.attr("data-reward-name"),
                nodo.attr("data-item-name"),
                nodo.text()
            ];

            for (const candidato of candidatos) {
                const nombre = nombreValido(candidato);
                if (nombre) return nombre;
            }
        }
    }

    // No se utilizan alt, title ni aria-label genéricos:
    // pueden contener nombres de streamers o metadatos de vídeos.
    let nombreArchivo = null;

    tarjeta.find("img, [data-image], [data-image-url]").each((_, elemento) => {
        if (nombreArchivo) return;

        const media = obtenerUrlMedia($, elemento);
        if (!media) return;

        try {
            const archivo = decodeURIComponent(
                new URL(media).pathname.split("/").pop() || ""
            );

            const sinExtension = archivo.replace(
                /\.(jpg|jpeg|png|webp)$/i,
                ""
            );

            const nombre = nombreValido(sinExtension);

            if (
                nombre &&
                !/^(image|thumbnail|preview|default|drop|avatar|profile)$/i.test(nombre)
            ) {
                nombreArchivo = nombre;
            }
        } catch {
            // Se ignora un nombre de archivo no válido.
        }
    });

    if (nombreArchivo) return nombreArchivo;

    // Último recurso: texto visible de la tarjeta.
    const lineas = String(textoOriginal || "")
        .split(/\n/)
        .map(limpiarTexto)
        .filter(Boolean);

    for (const linea of lineas) {
        const sinDuracion = obtenerTextoSinDuracion(linea);
        const nombre = nombreValido(sinDuracion);

        if (nombre) return nombre;
    }

    return null;
}

function obtenerNombreEquipo(texto) {
    const coincidencia = limpiarTexto(texto).match(
        /\bTeam\s+([A-Za-z0-9_.-]+)/i
    );

    return coincidencia
        ? `Team ${coincidencia[1]}`
        : null;
}

// ============================================================
// EXTRACCIÓN Y DEDUPLICACIÓN DE RECOMPENSAS
// ============================================================

function extraerTarjetas($, inicioOrden, finOrden) {
    const recompensas = [];
    const tarjetasProcesadas = new Set();
    const recompensasPorClave = new Map();

    const elementos = $("body *").toArray();

    elementos.forEach((elemento, indice) => {
        elemento.__dropsOrder = indice;
    });

    for (const elemento of elementos) {
        const orden = obtenerOrden(elemento);

        if (orden <= inicioOrden || orden >= finOrden) continue;

        const nodo = $(elemento);
        const duracionesNodo = extraerDuracionesEnTexto(nodo.text());

        if (duracionesNodo.length !== 1) continue;

        const duracion = duracionesNodo[0];
        const tarjeta = encontrarTarjeta($, elemento, duracion);

        if (!tarjeta || !tarjeta.length) continue;

        const elementoTarjeta = tarjeta.get(0);

        if (tarjetasProcesadas.has(elementoTarjeta)) continue;
        tarjetasProcesadas.add(elementoTarjeta);

        const textoOriginal = limpiarTexto(tarjeta.text());
        const sinRevelar = esDropSinRevelar(textoOriginal);

        const enlacesTwitch = obtenerEnlacesTwitch($, tarjeta);
        const equipo = obtenerNombreEquipo(textoOriginal);
        const streamerPrincipal = enlacesTwitch[0] || null;

        const nombre = sinRevelar
            ? "Próximamente"
            : obtenerNombreRecompensa($, tarjeta, textoOriginal);

        if (!nombre || nombre.length > 65) continue;

        if (
            /^(watch|watching|available|getting|drops|hours?|minutes?|twitchrivals)$/i.test(nombre) ||
            /^(sort by|online random|coming soon|very soon|upcoming|live now)$/i.test(nombre)
        ) {
            continue;
        }

        const imagen = sinRevelar
            ? null
            : obtenerImagenTarjeta($, tarjeta);

        const esDropDeEquipo = Boolean(
            equipo && enlacesTwitch.length
        );

        const recompensa = {
            nombre,
            streamer: esDropDeEquipo
                ? equipo
                : streamerPrincipal?.nombre || null,

            streamerUrl: esDropDeEquipo
                ? null
                : streamerPrincipal?.url || null,

            equipo: esDropDeEquipo
                ? equipo
                : null,

            participantes: esDropDeEquipo
                ? enlacesTwitch
                : [],

            tiempo: duracion.texto,
            imagen
        };

        const identidad = recompensa.equipo
            ? recompensa.equipo.toLowerCase()
            : recompensa.streamerUrl
                ? recompensa.streamerUrl.toLowerCase()
                : "general";

        const clave = [
            recompensa.nombre.toLowerCase(),
            recompensa.tiempo.toLowerCase(),
            identidad
        ].join("|");

        const existente = recompensasPorClave.get(clave);

        if (existente) {
            if (recompensa.participantes.length) {
                const participantesExistentes = new Set(
                    existente.participantes.map(p =>
                        p.url.toLowerCase()
                    )
                );

                for (const participante of recompensa.participantes) {
                    const url = participante.url.toLowerCase();

                    if (!participantesExistentes.has(url)) {
                        existente.participantes.push(participante);
                        participantesExistentes.add(url);
                    }
                }
            }

            if (!existente.imagen && recompensa.imagen) {
                existente.imagen = recompensa.imagen;
            }

            continue;
        }

        recompensasPorClave.set(clave, recompensa);
        recompensas.push(recompensa);
    }

    return recompensas;
}

// ============================================================
// FECHAS OFICIALES DE FACEPUNCH
// ============================================================

function extraerFechasOficiales($) {
    const fechas = [];

    $(".event-date .date").each((_, elemento) => {
        const nodo = $(elemento);
        const texto = limpiarTexto(nodo.text());
        const identificador = nodo.attr("data-date-id");
        const coincidencia = identificador?.match(/-(\d{10,13})$/);

        let milisegundos = coincidencia
            ? Number(coincidencia[1])
            : NaN;

        if (Number.isFinite(milisegundos) && milisegundos < 1e12) {
            milisegundos *= 1000;
        }

        if (!Number.isFinite(milisegundos) || milisegundos <= 0) {
            const bloque = nodo.closest(".event-date").html() || "";
            const scripts = [...bloque.matchAll(/new Date\(\s*(\d{13})\s*\)/gi)];

            const posicion = nodo.index();
            const scriptTimestamp = scripts[posicion];

            if (scriptTimestamp) {
                milisegundos = Number(scriptTimestamp[1]);
            }
        }

        if (Number.isFinite(milisegundos) && milisegundos > 0) {
            fechas.push({
                texto,
                timestamp: milisegundos,
                iso: new Date(milisegundos).toISOString()
            });
        }
    });

    return fechas.slice(0, 2);
}

function extraerContadorOficial($) {
    const contador = $(".hero-countdown.counter").first();
    if (!contador.length) return null;

    const etiqueta = limpiarTexto(
        contador.find(".counter-label").first().text()
    );

    function leerNumero(selector) {
        const texto = limpiarTexto(contador.find(selector).first().text());
        if (!texto) return null;

        const numero = Number(texto);
        return Number.isFinite(numero) && numero >= 0 ? numero : null;
    }

    const resultado = {
        etiqueta: etiqueta || null,
        dias: leerNumero(".value.day"),
        horas: leerNumero(".value.hour"),
        minutos: leerNumero(".value.minute"),
        segundos: leerNumero(".value.second")
    };

    const tieneValores = [
        resultado.dias,
        resultado.horas,
        resultado.minutos,
        resultado.segundos
    ].some(valor => valor !== null);

    return tieneValores || resultado.etiqueta ? resultado : null;
}

// ============================================================
// DATOS DE CAMPAÑA
// ============================================================

function extraerDatosCampana($, textoCompleto) {
    const encabezados = $("h1, h2, h3, h4, [role='heading']")
        .toArray()
        .map(elemento => ({
            texto: limpiarTexto($(elemento).text()),
            orden: obtenerOrden(elemento)
        }));

    const encabezadoCampana = encabezados.find(item =>
        /Twitch\s*Drops/i.test(item.texto) &&
        /Hosted\s*by/i.test(item.texto)
    );

    let numero = null;
    let anfitrion = null;
    const textoCabecera = encabezadoCampana?.texto ||
        limpiarTexto($("h1").first().text()) || "";

    const coincidenciaCabecera = textoCabecera.match(
        /Twitch\s*Drops\s*(?:Round\s*)?#?\s*(\d+)\s*Hosted\s*by\s+(.+?)(?=Base Invaders|General Drops|Streamer Drops|$)/i
    );

    if (coincidenciaCabecera) {
        numero = coincidenciaCabecera[1];
        anfitrion = limpiarTexto(coincidenciaCabecera[2]);
    }

    if (!numero) {
        const coincidencia = textoCabecera.match(
            /Twitch\s*Drops\s*(?:Round\s*)?#?\s*(\d+)/i
        );

        if (coincidencia) numero = coincidencia[1];
    }

    if (!anfitrion) {
        const coincidencia = textoCabecera.match(
            /Twitch\s*Drops\s*(?:Round\s*)?#?\s*\d+\s*Hosted\s*by\s+(.+?)(?=Base Invaders|General Drops|Streamer Drops|$)/i
        );

        if (coincidencia) anfitrion = limpiarTexto(coincidencia[1]);
    }

    const fechasOficiales = extraerFechasOficiales($);

    const fechaInicioTexto = fechasOficiales[0]?.texto || null;
    const fechaFinTexto = fechasOficiales[1]?.texto || null;

    const inicioCampana = fechasOficiales[0]?.iso || null;
    const finCampana = fechasOficiales[1]?.iso || null;

    const fechas = inicioCampana && finCampana
        ? `Inicio: ${formatearFechaChile(inicioCampana)}\nTérmino: ${formatearFechaChile(finCampana)}`
        : fechaInicioTexto && fechaFinTexto
            ? `${fechaInicioTexto} - ${fechaFinTexto}`
            : null;

    const contadorOficial = extraerContadorOficial($);

    let estado = null;

    if (inicioCampana && finCampana) {
        const ahora = Date.now();
        const inicio = new Date(inicioCampana).getTime();
        const fin = new Date(finCampana).getTime();

        if (ahora < inicio) {
            estado = "Próximamente";
        } else if (ahora < fin) {
            estado = "En curso";
        } else {
            estado = "Finalizada";
        }
    } else if (/\bLive\s*Now\b/i.test(textoCompleto)) {
        estado = "En curso";
    } else if (/\bUpcoming\b/i.test(textoCompleto)) {
        estado = "Próximamente";
    }

    let tema = null;

    if (/\bBase\s+Invaders\b/i.test(textoCompleto)) {
        tema = "Base Invaders";
    } else {
        const temaEncabezado = encabezados.find(item =>
            item.orden > (encabezadoCampana?.orden ?? -1) &&
            !/Twitch Drops|General Drops|Streamer Drops|Drops Metrics|Upcoming|Live Now/i.test(item.texto)
        );

        tema = temaEncabezado?.texto || null;
    }

    return {
        campana: numero
            ? `Twitch Drops Round ${numero}${anfitrion ? ` — Hosted by ${anfitrion}` : ""}`
            : null,
        estado,
        tema,
        fechas,
        inicioCampana,
        finCampana,
        contadorOficial
    };
}

// ============================================================
// CONSULTA A FACEPUNCH
// ============================================================

async function obtenerDropsOficiales() {
    const respuesta = await axios.get(FACEPUNCH_URL, {
        timeout: 25000,
        maxRedirects: 5,
        headers: {
            "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
            "Accept-Language": "es-CL,es;q=0.9,en-US;q=0.8,en;q=0.7"
        }
    });

    if (respuesta.status !== 200 || typeof respuesta.data !== "string") {
        throw new Error("Facepunch no devolvió una página HTML válida.");
    }

    const $ = cheerio.load(respuesta.data);
    const textoCompleto = limpiarTexto($("body").text());

    // Facepunch no siempre publica drops específicos de streamers.
    // La sección General Drops es la referencia mínima para reconocer la campaña.
    if (
        !textoCompleto ||
        !/Twitch\s*Drops/i.test(textoCompleto) ||
        !/General Drops/i.test(textoCompleto)
    ) {
        console.error("⚠️ Estructura Twitch Drops no reconocida:", {
            tituloPagina: limpiarTexto($("title").first().text()),
            encabezados: $("h1, h2, h3, h4, [role='heading']")
                .toArray()
                .map(elemento => limpiarTexto($(elemento).text()))
                .filter(Boolean)
                .slice(0, 20),
            textoInicial: textoCompleto.slice(0, 1000)
        });
        throw new Error("No se reconoció la estructura oficial de Twitch Drops.");
    }

    $("body *").each((indice, elemento) => {
        elemento.__dropsOrder = indice;
    });

    const general = buscarEncabezado($, /^General Drops\b/i);
    const streamer = buscarEncabezado($, /^Streamer Drops\b/i);
    const metricas = buscarEncabezado($, /^Drops Metrics\b/i);

    if (!general) {
        throw new Error("No se encontró la sección oficial General Drops.");
    }

    const ordenGeneral = obtenerOrden(general);
    const ordenMetricas = metricas
        ? obtenerOrden(metricas)
        : Number.MAX_SAFE_INTEGER;

    // Si no existe Streamer Drops, las recompensas generales terminan
    // en Drops Metrics (o al final de la página).
    const ordenFinGeneral = streamer
        ? obtenerOrden(streamer)
        : ordenMetricas;

    const generales = extraerTarjetas($, ordenGeneral, ordenFinGeneral);
    const streamers = streamer
        ? extraerTarjetas($, obtenerOrden(streamer), ordenMetricas)
        : [];
    const campana = extraerDatosCampana($, textoCompleto);

    if (!generales.length && !streamers.length) {
        const duracionesDetectadas = $("body *")
            .toArray()
            .map(elemento => limpiarTexto($(elemento).text()))
            .filter(texto =>
                /\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?)\b/i.test(texto)
            )
            .slice(0, 12);

        const imagenesDetectadas = $(
            "img, video[poster], [data-image], [data-thumbnail], [style*='background-image']"
        ).length;

        console.error("❌ Diagnóstico de Twitch Drops sin recompensas:", {
            url: respuesta.request?.res?.responseUrl || FACEPUNCH_URL,
            tituloPagina: limpiarTexto($("title").first().text()),
            encabezados: $("h1, h2, h3, h4, [role='heading']")
                .toArray()
                .map(elemento => limpiarTexto($(elemento).text()))
                .filter(Boolean)
                .slice(0, 20),
            cantidadElementos: $("body *").length,
            cantidadImagenes: imagenesDetectadas,
            ejemplosDuracion: duracionesDetectadas,
            textoInicial: textoCompleto.slice(0, 1200)
        });

        throw new Error(
            "No se pudieron identificar las recompensas oficiales. " +
            "Revisa el diagnóstico anterior: puede haber cambiado el HTML de Facepunch."
        );
    }

    const datos = {
        campana: campana.campana || "Campaña oficial de Rust",
        estado: campana.estado || "Consulta oficial",
        tema: campana.tema,
        fechas: campana.fechas,
        inicioCampana: campana.inicioCampana,
        finCampana: campana.finCampana,
        contadorOficial: campana.contadorOficial,
        generales,
        streamers,
        consultado: new Date().toISOString()
    };

    console.log("🟣 Twitch Drops extraídos:", JSON.stringify({
        campana: datos.campana,
        estado: datos.estado,
        tema: datos.tema,
        fechas: datos.fechas,
        inicioCampana: datos.inicioCampana,
        finCampana: datos.finCampana,
        contadorOficial: datos.contadorOficial,
        generales: generales.map(({ nombre, tiempo, imagen }) => ({
            nombre,
            tiempo,
            imagen: Boolean(imagen)
        })),
        streamers: streamers.map(({
            nombre,
            streamer,
            streamerUrl,
            tiempo,
            imagen
        }) => ({
            nombre,
            streamer,
            streamerUrl,
            tiempo,
            imagen: Boolean(imagen)
        }))
    }));

    return {
        fuente: FACEPUNCH_URL,
        ...datos
    };
}

// ============================================================
// CUENTA REGRESIVA PARA DISCORD
// ============================================================

function crearCampoCuentaRegresiva(datos) {
    const ahora = Date.now();

    const inicio = datos.inicioCampana
        ? new Date(datos.inicioCampana).getTime()
        : NaN;

    const fin = datos.finCampana
        ? new Date(datos.finCampana).getTime()
        : NaN;

    let objetivo;
    let titulo;

    if (Number.isFinite(inicio) && ahora < inicio) {
        objetivo = inicio;
        titulo = "⏳ COMIENZA EN";
    } else if (Number.isFinite(fin) && ahora < fin) {
        objetivo = fin;
        titulo = "🏁 FINALIZA EN";
    } else {
        return null;
    }

    const totalSegundos = Math.max(
        0,
        Math.floor((objetivo - ahora) / 1000)
    );

    const dias = Math.floor(totalSegundos / 86400);
    const horas = Math.floor((totalSegundos % 86400) / 3600);
    const minutos = Math.floor((totalSegundos % 3600) / 60);
    const segundos = totalSegundos % 60;
    const timestampDiscord = Math.floor(objetivo / 1000);

    return {
        name: titulo,
        value:
            `**${dias}** días · **${horas}** horas\n` +
            `**${minutos}** minutos · **${segundos}** segundos\n\n` +
            `<t:${timestampDiscord}:R>`,
        inline: false
    };
}

// ============================================================
// EMBEDS
// ============================================================

function crearEmbedSeccion(titulo, descripcion, datos) {
    const embed = new EmbedBuilder()
        .setColor(0x9146ff)
        .setTitle(titulo)
        .setURL(FACEPUNCH_URL)
        .setDescription(descripcion)
        .setFooter({
            text: "RustLogix • Fuente oficial de Facepunch"
        })
        .setTimestamp(new Date(datos.consultado));

    const cuentaRegresiva = crearCampoCuentaRegresiva(datos);
    if (cuentaRegresiva) embed.addFields(cuentaRegresiva);

    if (datos.tema) {
        embed.addFields({
            name: "🎯 Campaña",
            value: datos.tema,
            inline: true
        });
    }

    const fechas = formatearRangoFechas(datos);

    if (fechas) {
        embed.addFields({
            name: "📅 Fechas oficiales",
            value: fechas,
            inline: false
        });
    }

    const contador = datos.contadorOficial;
    const tieneContadorCompleto = contador &&
        [contador.dias, contador.horas, contador.minutos, contador.segundos]
            .every(valor => Number.isFinite(valor));

    if (tieneContadorCompleto) {
        embed.addFields({
            name: "⏱️ Contador leído de Facepunch",
            value:
                `**${contador.dias}** días · ` +
                `**${contador.horas}** horas · ` +
                `**${contador.minutos}** minutos · ` +
                `**${contador.segundos}** segundos`,
            inline: false
        });
    } else {
        embed.addFields({
            name: "⏱️ Cuenta regresiva",
            value: "Calculada con las fechas oficiales de Facepunch.",
            inline: false
        });
    }

    return embed;
}

function crearEmbedRecompensa(recompensa, datos, esStreamer = false) {
    const proximamente = /^Próximamente$/i.test(recompensa.nombre);
    const equipo = recompensa.equipo || null;
    const participantes = Array.isArray(recompensa.participantes)
        ? recompensa.participantes
        : [];

    const titulo = equipo
        ? `🎮 ${recompensa.nombre} — ${equipo}`
        : `${esStreamer ? "🎮" : "🎁"} ${recompensa.nombre}`;

    const embed = new EmbedBuilder()
        .setColor(esStreamer ? 0x6441a5 : 0x9146ff)
        .setTitle(titulo.slice(0, 256))
        .setURL(
            recompensa.streamerUrl ||
            participantes[0]?.url ||
            FACEPUNCH_URL
        )
        .setDescription(
            `**Campaña:** ${datos.campana}\n` +
            `**Estado:** ${datos.estado}` +
            (equipo ? `\n**Equipo:** ${equipo}` : "") +
            (proximamente
                ? "\n\nEl objeto está pendiente de revelación oficial."
                : "")
        )
        .addFields(
            {
                name: "⏱️ Tiempo necesario",
                value: recompensa.tiempo || "Duración no detectada",
                inline: true
            },
            {
                name: "📦 Tipo",
                value: equipo
                    ? "Drop exclusivo de equipo"
                    : esStreamer
                        ? "Drop de canal oficial"
                        : "Drop general",
                inline: true
            },
            {
                name: "🔗 Fuente oficial",
                value: `[Consultar Facepunch](${FACEPUNCH_URL})`,
                inline: false
            }
        )
        .setFooter({
            text: "RustLogix • Fuente oficial de Facepunch"
        })
        .setTimestamp(new Date(datos.consultado));

    if (participantes.length) {
        const bloques = [];
        let bloque = "";

        for (const participante of participantes) {
            const linea =
                `[${escaparMarkdown(participante.nombre)}](${participante.url})`;

            const siguiente = bloque
                ? `${bloque} · ${linea}`
                : linea;

            if (siguiente.length > 1000) {
                if (bloque) bloques.push(bloque);
                bloque = linea;
            } else {
                bloque = siguiente;
            }
        }

        if (bloque) bloques.push(bloque);

        bloques.slice(0, 3).forEach((valor, indice) => {
            embed.addFields({
                name: indice === 0
                    ? `👥 Participantes (${participantes.length})`
                    : `👥 Participantes (continuación ${indice + 1})`,
                value: valor,
                inline: false
            });
        });
    } else if (esStreamer && recompensa.streamer) {
        embed.addFields({
            name: "🎮 Canal de Twitch",
            value:
                `[${escaparMarkdown(recompensa.streamer)}]` +
                `(${recompensa.streamerUrl || FACEPUNCH_URL})`,
            inline: true
        });
    }

    if (!proximamente && esImagenValida(recompensa.imagen)) {
        embed.setImage(recompensa.imagen);
    }

    return embed;
}

function crearEmbedsDrops(datos) {
    const embeds = [];

    embeds.push(
        crearEmbedSeccion(
            "🎁 DROPS GENERALES",
            `Recompensas generales de Rust.\n\n` +
            `**Campaña:** ${datos.campana}\n` +
            `**Estado:** ${datos.estado}\n` +
            `**Recompensas:** ${(datos.generales || []).length} generales · ${(datos.streamers || []).length} de streamer/equipo`,
            datos
        )
    );

    for (const recompensa of datos.generales || []) {
        embeds.push(crearEmbedRecompensa(recompensa, datos, false));
    }

    embeds.push(
        crearEmbedSeccion(
            "🎮 DROPS ESPECÍFICOS DE STREAMERS",
            `Recompensas vinculadas a canales de Twitch.\n\n` +
            `**Campaña:** ${datos.campana}\n` +
            `**Estado:** ${datos.estado}`,
            datos
        )
    );

    for (const recompensa of datos.streamers || []) {
        embeds.push(crearEmbedRecompensa(recompensa, datos, true));
    }

    return embeds;
}

function crearEmbedDrops(datos) {
    return crearEmbedsDrops(datos)[0] ||
        new EmbedBuilder()
            .setColor(0x9146ff)
            .setTitle("🎁 Rust — Twitch Drops oficiales")
            .setURL(FACEPUNCH_URL)
            .setDescription("No se encontraron recompensas disponibles.");
}

// ============================================================
// FIRMA DE CAMPAÑA
// ============================================================

function firmaCampana(datos) {
    return JSON.stringify({
        campana: datos.campana,
        estado: datos.estado,
        tema: datos.tema,
        fechas: datos.fechas,
        inicioCampana: datos.inicioCampana,
        finCampana: datos.finCampana,
        cuentaRegresivaTick: Math.floor(Date.now() / INTERVALO_REVISION),
        generales: datos.generales,
        streamers: datos.streamers
    });
}

// ============================================================
// PUBLICACIÓN MANUAL: /DROPS RUST
// ============================================================

async function publicarRustDrops(interaction) {
    const datos = await obtenerDropsOficiales();
    const embeds = crearEmbedsDrops(datos);

    if (!embeds.length) {
        await interaction.editReply({
            content: "No se encontraron recompensas oficiales.",
            embeds: []
        });

        return datos;
    }

    await interaction.editReply({
        content: "",
        embeds: [embeds[0]],
        allowedMentions: { parse: [] }
    });

    for (const embed of embeds.slice(1)) {
        await interaction.followUp({
            embeds: [embed],
            allowedMentions: { parse: [] }
        });
    }

    console.log(
        `✅ /drops rust: publicados ${embeds.length} mensajes independientes.`
    );

    return datos;
}

// ============================================================
// COMPATIBILIDAD CON MONGODB
// ============================================================

function obtenerIdsMensajes(monitor) {
    if (Array.isArray(monitor.messageIds) && monitor.messageIds.length) {
        return monitor.messageIds
            .map(id => String(id).trim())
            .filter(Boolean);
    }

    if (!monitor.messageId) return [];

    return String(monitor.messageId)
        .split(",")
        .map(id => id.trim())
        .filter(Boolean);
}

function guardarIdsMensajes(monitor, ids) {
    monitor.messageId = ids.join(",");

    if (RustDropsMonitor.schema.path("messageIds")) {
        monitor.messageIds = ids;
    }
}

// ============================================================
// REVISIÓN AUTOMÁTICA
// ============================================================

async function revisarDropsAutomaticos() {
    if (revisando || !cliente) return;

    revisando = true;

    try {
        const monitores = await RustDropsMonitor.find({
            active: true,
            channelId: { $exists: true, $ne: null }
        });

        if (!monitores.length) return;

        let datos;

        try {
            datos = await obtenerDropsOficiales();
        } catch (error) {
            console.error(
                "❌ No se pudieron consultar los Drops oficiales:",
                error.message
            );
            return;
        }

        const firma = firmaCampana(datos);
        const embeds = crearEmbedsDrops(datos);

        if (!embeds.length) {
            console.warn(
                "⚠️ No se generaron embeds. Se conservan los mensajes actuales."
            );
            return;
        }

        for (const monitor of monitores) {
            try {
                const canal = await cliente.channels
                    .fetch(monitor.channelId)
                    .catch(() => null);

                if (!canal || !canal.isTextBased() || !canal.messages) {
                    console.warn(
                        `⚠️ Canal de Drops no disponible: ${monitor.channelId}`
                    );
                    continue;
                }

                const idsGuardados = obtenerIdsMensajes(monitor);
                const mensajes = [];

                for (const id of idsGuardados) {
                    const mensaje = await canal.messages
                        .fetch(id)
                        .catch(() => null);

                    mensajes.push(mensaje);
                }

                const mismaFirma = monitor.campaignSignature === firma;
                const todosExisten =
                    mensajes.length === embeds.length &&
                    mensajes.every(Boolean);

                if (mismaFirma && todosExisten) {
                    monitor.lastCheckedAt = new Date();
                    await monitor.save();
                    continue;
                }

                const nuevosIds = [];

                for (let i = 0; i < embeds.length; i++) {
                    let mensaje = mensajes[i] || null;

                    if (mensaje) {
                        await mensaje.edit({
                            content: "",
                            embeds: [embeds[i]],
                            allowedMentions: { parse: [] }
                        });
                    } else {
                        mensaje = await canal.send({
                            embeds: [embeds[i]],
                            allowedMentions: { parse: [] }
                        });
                    }

                    nuevosIds.push(mensaje.id);
                }

                for (let i = embeds.length; i < mensajes.length; i++) {
                    const mensaje = mensajes[i];

                    if (mensaje) {
                        await mensaje.delete().catch(error => {
                            console.warn(
                                `⚠️ No se pudo eliminar el mensaje ${mensaje.id}:`,
                                error.message
                            );
                        });
                    }
                }

                guardarIdsMensajes(monitor, nuevosIds);

                monitor.campaignKey =
                    datos.inicioCampana ||
                    datos.campana ||
                    null;

                monitor.campaignName = datos.campana;
                monitor.campaignSignature = firma;
                monitor.lastCheckedAt = new Date();

                await monitor.save();

                console.log(
                    `✅ Twitch Drops actualizados en ` +
                    `${canal.guild?.name || canal.id}: ` +
                    `${embeds.length} mensajes.`
                );
            } catch (error) {
                console.error(
                    `❌ Error actualizando Drops en ${monitor.guildId}:`,
                    error
                );
            }
        }
    } catch (error) {
        console.error(
            "❌ Error revisando monitores de Twitch Drops:",
            error
        );
    } finally {
        revisando = false;
    }
}

// ============================================================
// INICIAR MONITOR
// ============================================================

function iniciarDropsAutomaticos(client) {
    if (temporizadorIniciado) return;

    cliente = client;
    iniciarVigilanciaStreamers(client, obtenerDropsOficiales);
    temporizadorIniciado = true;

    console.log(
        "🟣 Monitor oficial de Twitch Drops iniciado. Actualización cada minuto."
    );

    revisarDropsAutomaticos().catch(console.error);

    setInterval(() => {
        revisarDropsAutomaticos().catch(console.error);
    }, INTERVALO_REVISION);
}

// ============================================================
// EXPORTACIONES
// ============================================================

module.exports = {
    obtenerDropsOficiales,
    crearEmbedDrops,
    crearEmbedsDrops,
    publicarRustDrops,
    iniciarDropsAutomaticos,
    revisarDropsAutomaticos
};
