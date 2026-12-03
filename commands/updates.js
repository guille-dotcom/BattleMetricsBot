
const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const axios = require("axios");
const cheerio = require("cheerio");

const FUENTES = {
    devblog: "https://rust.facepunch.com/news/?category=devblog",
    official: "https://rust.facepunch.com/changes",
    staging: "https://rust.wiki/coming-soon"
};

const DEEPL_API_URL = "https://api-free.deepl.com/v2/translate";
const ZONA_HORARIA = "America/Santiago";
const DIAS_CICLO = 7;

const COLORES = {
    principal: 0xD35400,
    oficial: 0x2ECC71,
    staging: 0xE67E22
};

const TEMAS_RELEVANTES = [
    "turret", "auto turret", "shotgun trap", "flame turret", "sam site",
    "weapon", "rifle", "pistol", "shotgun", "bow", "crossbow",
    "ammo", "bullet", "damage", "recoil", "attachment",
    "building", "wall", "door", "foundation", "roof", "stairs",
    "deployable", "monument", "outpost", "bandit", "tunnel",
    "vehicle", "car", "horse", "helicopter", "scrap heli",
    "boat", "submarine", "train", "locomotive", "motorbike",
    "loot", "crate", "barrel", "container", "drop",
    "npc", "scientist", "bradley", "patrol helicopter",
    "animal", "wolf", "bear", "boar", "shark",
    "inventory", "craft", "blueprint", "research", "workbench",
    "food", "water", "radiation", "cold", "healing", "health",
    "spawn", "respawn", "safe zone", "performance", "optimization",
    "fps", "stability", "interface", "map", "terrain",
    "farming", "crop", "electricity", "industrial",
    "rocket", "explosive", "raid", "tech tree", "technology tree"
];

const TEMAS_ES = [
    "torreta", "torretas", "trampa", "arma", "armas", "rifle",
    "pistola", "escopeta", "arco", "munición", "daño",
    "retroceso", "construcción", "pared", "puerta", "cimiento",
    "techo", "escalera", "monumento", "vehículo", "coche",
    "caballo", "helicóptero", "barco", "submarino", "tren",
    "botín", "caja", "barril", "contenedor", "científico",
    "inventario", "fabricación", "plano", "investigación",
    "banco de trabajo", "comida", "agua", "radiación",
    "curación", "salud", "rendimiento", "optimización",
    "interfaz", "mapa", "terreno", "electricidad",
    "industrial", "cohete", "explosivo", "saqueo",
    "árbol tecnológico", "árbol de tecnología"
];

const GRUPOS_TEMATICOS = [
    {
        nombre: "Torretas y defensas",
        clave: "torretas",
        patrones: [
            /\bauto(?:matic)? turret(s)?\b/i,
            /\bturret(s)?\b/i,
            /\btorreta(s)?\b/i,
            /\bsam site(s)?\b/i,
            /\bshotgun trap(s)?\b/i,
            /\bflame turret(s)?\b/i
        ]
    },
    {
        nombre: "Armas y combate",
        clave: "armas",
        patrones: [
            /\bweapon(s)?\b/i, /\brifle(s)?\b/i,
            /\bpistol(s)?\b/i, /\bshotgun(s)?\b/i,
            /\bbow(s)?\b/i, /\bcrossbow(s)?\b/i,
            /\bammo\b/i, /\bbullet(s)?\b/i,
            /\bdamage\b/i, /\brecoil\b/i,
            /\battachment(s)?\b/i, /\barma(s)?\b/i,
            /\bmunición\b/i, /\bdaño\b/i
        ]
    },
    {
        nombre: "Progresión y tecnología",
        clave: "progresion",
        patrones: [
            /\btech tree(s)?\b/i,
            /\btechnology tree(s)?\b/i,
            /\bworkbench\b/i,
            /\bresearch\b/i,
            /\bblueprint(s)?\b/i,
            /\bárbol tecnológico\b/i,
            /\bárbol de tecnología\b/i,
            /\binvestigación\b/i
        ]
    },
    {
        nombre: "Construcción",
        clave: "construccion",
        patrones: [
            /\bbuilding\b/i, /\bwall(s)?\b/i,
            /\bdoor(s)?\b/i, /\bfoundation(s)?\b/i,
            /\broof(s)?\b/i, /\bstairs?\b/i,
            /\bconstrucción\b/i, /\bpared(es)?\b/i,
            /\bpuerta(s)?\b/i
        ]
    },
    {
        nombre: "Vehículos",
        clave: "vehiculos",
        patrones: [
            /\bvehicle(s)?\b/i, /\bcars?\b/i,
            /\bhorse(s)?\b/i, /\bhelicopter(s)?\b/i,
            /\bboat(s)?\b/i, /\bsubmarine(s)?\b/i,
            /\btrain(s)?\b/i, /\bvehículo(s)?\b/i,
            /\bcoche(s)?\b/i, /\bbarco(s)?\b/i
        ]
    },
    {
        nombre: "Monumentos y mundo",
        clave: "mundo",
        patrones: [
            /\bmonument(s)?\b/i, /\boutpost\b/i,
            /\bbandit camp\b/i, /\btunnel(s)?\b/i,
            /\bmap\b/i, /\bterrain\b/i,
            /\bmonumento(s)?\b/i, /\bmapa\b/i
        ]
    },
    {
        nombre: "Botín y objetos",
        clave: "objetos",
        patrones: [
            /\bloot\b/i, /\bcrate(s)?\b/i,
            /\bbarrel(s)?\b/i, /\bdeployable(s)?\b/i,
            /\binventory\b/i, /\bcontainer(s)?\b/i,
            /\bbotín\b/i, /\binventario\b/i
        ]
    },
    {
        nombre: "NPC y animales",
        clave: "npc",
        patrones: [
            /\bscientist(s)?\b/i, /\bbradley\b/i,
            /\bNPC(s)?\b/i, /\bwolf\b/i,
            /\bbear\b/i, /\bshark\b/i,
            /\bcientífico(s)?\b/i, /\banimal(es)?\b/i
        ]
    },
    {
        nombre: "Electricidad e industria",
        clave: "electricidad",
        patrones: [
            /\belectricity\b/i, /\bindustrial\b/i,
            /\bwater pump\b/i, /\belectricidad\b/i
        ]
    },
    {
        nombre: "Supervivencia y mecánicas",
        clave: "supervivencia",
        patrones: [
            /\bfood\b/i, /\bwater\b/i,
            /\bradiation\b/i, /\bcold\b/i,
            /\bhealing\b/i, /\bhealth\b/i,
            /\bspawn\b/i, /\brespawn\b/i,
            /\bcomida\b/i, /\bradiación\b/i,
            /\bsalud\b/i
        ]
    },
    {
        nombre: "Rendimiento e interfaz",
        clave: "rendimiento",
        patrones: [
            /\bperformance\b/i, /\boptimization\b/i,
            /\bfps\b/i, /\bstability\b/i,
            /\binterface\b/i, /\brendimiento\b/i,
            /\boptimización\b/i
        ]
    }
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
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

function obtenerFechaChile() {
    const partes = new Intl.DateTimeFormat("en-CA", {
        timeZone: ZONA_HORARIA,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

    const valores = {};

    for (const parte of partes) {
        if (parte.type !== "literal") {
            valores[parte.type] = parte.value;
        }
    }

    return new Date(
        Number(valores.year),
        Number(valores.month) - 1,
        Number(valores.day),
        12
    );
}

function obtenerPrimerViernes(anio, mes) {
    const fecha = new Date(anio, mes, 1, 12);
    const dia = fecha.getDay();
    const diferencia = (5 - dia + 7) % 7;

    fecha.setDate(1 + diferencia);

    return fecha;
}

function obtenerPeriodoActual() {
    const hoy = obtenerFechaChile();

    let inicio = obtenerPrimerViernes(
        hoy.getFullYear(),
        hoy.getMonth()
    );

    // Si todavía no llega el primer viernes del mes,
    // el ciclo sigue perteneciendo al mes anterior.
    if (hoy < inicio) {
        const mesAnterior = new Date(
            hoy.getFullYear(),
            hoy.getMonth() - 1,
            1,
            12
        );

        inicio = obtenerPrimerViernes(
            mesAnterior.getFullYear(),
            mesAnterior.getMonth()
        );
    }

    return {
        inicio,
        fin: hoy,
        inicioISO: fechaISO(inicio),
        finISO: fechaISO(hoy)
    };
}

function fechaISO(fecha) {
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, "0");
    const dia = String(fecha.getDate()).padStart(2, "0");

    return `${anio}-${mes}-${dia}`;
}

function formatearFecha(fecha) {
    return new Intl.DateTimeFormat("es-CL", {
        timeZone: ZONA_HORARIA,
        day: "2-digit",
        month: "long",
        year: "numeric"
    }).format(fecha);
}

function convertirFecha(valor) {
    if (!valor) return null;

    const fecha = new Date(valor);

    if (Number.isNaN(fecha.getTime())) return null;

    return fecha;
}

function obtenerFechaDeTexto(texto) {
    const limpio = limpiarTexto(texto);

    const meses = {
        january: 0, jan: 0,
        february: 1, feb: 1,
        march: 2, mar: 2,
        april: 3, apr: 3,
        may: 4,
        june: 5, jun: 5,
        july: 6, jul: 6,
        august: 7, aug: 7,
        september: 8, sep: 8,
        october: 9, oct: 9,
        november: 10, nov: 10,
        december: 11, dec: 11
    };

    const coincidencia = limpio.match(
        /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|oct|november|nov|december|dec)\s+(\d{1,2}),?\s+(\d{4})\b/i
    );

    if (!coincidencia) return null;

    const mes = meses[coincidencia[1].toLowerCase()];

    return new Date(
        Number(coincidencia[3]),
        mes,
        Number(coincidencia[2]),
        12
    );
}

function fechaDentroDelPeriodo(fecha, periodo) {
    if (!fecha) return false;

    const fechaLocal = new Date(
        fecha.toLocaleString("en-US", {
            timeZone: ZONA_HORARIA
        })
    );

    const inicio = new Date(periodo.inicio);
    const fin = new Date(periodo.fin);

    inicio.setHours(0, 0, 0, 0);
    fin.setHours(23, 59, 59, 999);
    fechaLocal.setHours(0, 0, 0, 0);

    return fechaLocal >= inicio && fechaLocal <= fin;
}

async function obtenerPagina(url) {
    const respuesta = await axios.get(url, {
        timeout: 30000,
        headers: {
            "User-Agent": "Mozilla/5.0 RustLogix/4.0",
            Accept: "text/html,application/xhtml+xml"
        }
    });

    return cheerio.load(respuesta.data);
}

async function traducirTextos(textos) {
    const originales = textos.map(limpiarTexto);

    if (!originales.length) return [];

    const apiKey = process.env.DEEPL_API_KEY;

    if (!apiKey) return originales;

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

        return originales.map((original, indice) =>
            limpiarTexto(traducciones[indice]?.text) || original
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

    if (contenido.length < 25) return false;

    return [...TEMAS_RELEVANTES, ...TEMAS_ES].some(tema =>
        contenido.includes(tema)
    );
}

function obtenerGrupo(texto) {
    return GRUPOS_TEMATICOS.find(grupo =>
        grupo.patrones.some(patron => patron.test(texto))
    ) || {
        nombre: "Cambios de Rust",
        clave: "general"
    };
}

function extraerFechaElemento($, elemento) {
    const nodo = $(elemento);

    const candidatos = [
        nodo.attr("datetime"),
        nodo.attr("content"),
        nodo.find("time").first().attr("datetime"),
        nodo.find("time").first().text(),
        nodo.find("[datetime]").first().attr("datetime"),
        nodo.find("[itemprop='datePublished']").attr("content"),
        nodo.find("[itemprop='datePublished']").attr("datetime"),
        nodo.find("meta[property='article:published_time']").attr("content"),
        nodo.find("meta[name='date']").attr("content"),
        nodo.text()
    ];

    for (const candidato of candidatos) {
        const fecha = convertirFecha(candidato);

        if (fecha) return fecha;

        const fechaTexto = obtenerFechaDeTexto(candidato || "");

        if (fechaTexto) return fechaTexto;
    }

    return null;
}

function obtenerFechaArticulo($) {
    const selectores = [
        "meta[property='article:published_time']",
        "meta[name='date']",
        "meta[name='publish-date']",
        "meta[itemprop='datePublished']",
        "time[datetime]",
        "[itemprop='datePublished']"
    ];

    for (const selector of selectores) {
        const elemento = $(selector).first();

        if (!elemento.length) continue;

        const valor =
            elemento.attr("content") ||
            elemento.attr("datetime") ||
            elemento.text();

        const fecha = convertirFecha(valor) ||
            obtenerFechaDeTexto(valor);

        if (fecha) return fecha;
    }

    const textoPagina = limpiarTexto($("body").text());

    return obtenerFechaDeTexto(textoPagina);
}

function extraerContenidoArticulo($) {
    const root = $("article").first().length
        ? $("article").first()
        : $("main").first().length
            ? $("main").first()
            : $("body");

    const parrafos = [];

    root.find("h1, h2, h3, p, li").each((_, elemento) => {
        const texto = limpiarTexto($(elemento).text());

        if (
            texto.length >= 30 &&
            texto.length <= 1800 &&
            !/cookie|privacy policy|subscribe|sign up/i.test(texto)
        ) {
            parrafos.push(texto);
        }
    });

    return [...new Set(parrafos)];
}

function extraerEnlacesDevblog($) {
    const encontrados = new Map();

    $("a[href]").each((_, elemento) => {
        const href = $(elemento).attr("href");

        if (!href) return;

        let url;

        try {
            url = new URL(href, "https://rust.facepunch.com");
        } catch {
            return;
        }

        if (url.hostname !== "rust.facepunch.com") return;

        if (
            !url.pathname.startsWith("/news/") ||
            url.pathname === "/news/"
        ) {
            return;
        }

        const titulo = limpiarTexto(
            $(elemento).text() ||
            $(elemento).attr("aria-label") ||
            $(elemento).find("img").attr("alt")
        );

        if (!titulo || titulo.length < 4) return;

        const clave = url.pathname.replace(/\/$/, "");

        if (!encontrados.has(clave)) {
            encontrados.set(clave, {
                url: url.href,
                titulo
            });
        }
    });

    return [...encontrados.values()].slice(0, 35);
}

function extraerFragmentosRelevantes(parrafos) {
    return parrafos.filter(texto =>
        esCambioRelevante(texto)
    );
}

function agruparCambios(cambios) {
    const grupos = new Map();

    for (const cambio of cambios) {
        const grupo = obtenerGrupo(cambio.texto);
        const clave = grupo.clave;

        if (!grupos.has(clave)) {
            grupos.set(clave, {
                categoria: grupo.nombre,
                clave,
                fragmentos: [],
                fechas: [],
                fuentes: new Set(),
                estados: new Set(),
                articulos: new Set()
            });
        }

        const destino = grupos.get(clave);
        const textoNormalizado = normalizarClave(cambio.texto);

        const yaExiste = destino.fragmentos.some(fragmento =>
            normalizarClave(fragmento) === textoNormalizado
        );

        if (!yaExiste) {
            destino.fragmentos.push(cambio.texto);
        }

        if (cambio.fecha) {
            destino.fechas.push(cambio.fecha);
        }

        destino.fuentes.add(cambio.url);
        destino.estados.add(cambio.estado);

        if (cambio.articulo) {
            destino.articulos.add(cambio.articulo);
        }
    }

    return [...grupos.values()];
}

async function obtenerDevblog(periodo) {
    console.log("📰 Consultando Devblog de Facepunch...");

    const $ = await obtenerPagina(FUENTES.devblog);
    const enlaces = extraerEnlacesDevblog($);

    console.log(
        `📰 Artículos encontrados en Devblog: ${enlaces.length}`
    );

    const resultados = [];

    for (const articulo of enlaces) {
        try {
            const pagina = await obtenerPagina(articulo.url);
            const fecha = obtenerFechaArticulo(pagina);

            if (!fecha) {
                console.log(
                    `⏭️ Devblog sin fecha verificable: ${articulo.titulo}`
                );
                continue;
            }

            if (!fechaDentroDelPeriodo(fecha, periodo)) {
                continue;
            }

            const parrafos = extraerContenidoArticulo(pagina);
            const relevantes = extraerFragmentosRelevantes(parrafos);

            if (!relevantes.length) continue;

            for (const texto of relevantes) {
                resultados.push({
                    texto,
                    fecha,
                    tipo: "oficial",
                    estado: "Publicado por Facepunch",
                    url: articulo.url,
                    articulo: articulo.titulo
                });
            }

            console.log(
                `✅ Devblog válido: ${articulo.titulo} (${fechaISO(fecha)})`
            );
        } catch (error) {
            console.error(
                `Error leyendo Devblog ${articulo.url}:`,
                error.message
            );
        }
    }

    return resultados;
}

function extraerCambiosConFecha($, periodo) {
    const resultados = [];

    $("time, [datetime], [itemprop='datePublished']").each((_, elemento) => {
        const fecha = extraerFechaElemento($, elemento);

        if (!fecha || !fechaDentroDelPeriodo(fecha, periodo)) {
            return;
        }

        let contenedor = $(elemento);

        for (let i = 0; i < 4; i++) {
            if (!contenedor.parent().length) break;
            contenedor = contenedor.parent();
        }

        const texto = limpiarTexto(contenedor.text());

        if (!esCambioRelevante(texto)) return;

        resultados.push({
            texto,
            fecha,
            tipo: "oficial",
            estado: "Confirmado por Facepunch",
            url: FUENTES.official
        });
    });

    return resultados;
}

async function obtenerCambiosOficiales(periodo) {
    console.log("🟢 Consultando changelog oficial...");

    const $ = await obtenerPagina(FUENTES.official);
    const cambios = extraerCambiosConFecha($, periodo);

    console.log(
        `🟢 Cambios oficiales fechados dentro del período: ${cambios.length}`
    );

    return cambios;
}

async function obtenerStaging(periodo) {
    console.log("🧪 Consultando Staging...");

    const $ = await obtenerPagina(FUENTES.staging);
    const root = $("main").first().length
        ? $("main").first()
        : $("body");

    const resultados = [];

    root.find("li, p, article, tr").each((_, elemento) => {
        const texto = limpiarTexto($(elemento).text());

        if (!esCambioRelevante(texto)) return;

        const fecha = extraerFechaElemento($, elemento);

        // La página de Staging suele mostrar una lista sin fechas
        // individuales. No atribuimos la fecha de consulta a esos cambios.
        if (!fecha || !fechaDentroDelPeriodo(fecha, periodo)) {
            return;
        }

        resultados.push({
            texto,
            fecha,
            tipo: "staging",
            estado: "En pruebas · Staging",
            url: FUENTES.staging
        });
    });

    console.log(
        `🧪 Cambios de Staging con fecha verificable: ${resultados.length}`
    );

    return resultados;
}

function crearExplicacion(fragmentos) {
    const textos = fragmentos
        .map(texto => limpiarTexto(texto))
        .filter(Boolean);

    const unicos = [];
    const vistos = new Set();

    for (const texto of textos) {
        const clave = normalizarClave(texto);

        if (!clave || vistos.has(clave)) continue;

        vistos.add(clave);
        unicos.push(texto);
    }

    // Unimos las menciones del mismo tema sin repetir la misma frase.
    return limitar(unicos.slice(0, 5).join(" "), 850);
}

function crearEmbeds(grupos, periodo) {
    const MAX_CARACTERES = 5400;
    const MAX_CAMPOS = 20;

    const campos = [];

    for (const grupo of grupos) {
        const explicacion = crearExplicacion(grupo.fragmentos);

        if (!explicacion) continue;

        const fechasOrdenadas = grupo.fechas
            .sort((a, b) => a - b);

        const fechaTexto = fechasOrdenadas.length
            ? formatearFecha(fechasOrdenadas[0])
            : "No disponible";

        const estados = [...grupo.estados];
        const fuentes = [...grupo.fuentes];

        const estado = estados.includes("Publicado por Facepunch")
            ? "Publicado por Facepunch"
            : estados.includes("Confirmado por Facepunch")
                ? "Confirmado por Facepunch"
                : "En pruebas · Staging";

        const enlaces = fuentes
            .slice(0, 3)
            .map(url => `[Fuente](${url})`)
            .join(" · ");

        const valor = [
            `**Qué cambia:** ${explicacion}`,
            `**Fecha:** ${fechaTexto}`,
            `**Estado:** ${estado}`,
            enlaces
        ].filter(Boolean).join("\n");

        campos.push({
            name: limitar(grupo.categoria, 250),
            value: limitar(valor, 1024),
            inline: false
        });
    }

    const camposFinales = [];
    let caracteres = 0;

    for (const campo of campos) {
        const coste = campo.name.length + campo.value.length;

        if (
            camposFinales.length >= MAX_CAMPOS ||
            caracteres + coste > MAX_CARACTERES
        ) {
            break;
        }

        camposFinales.push(campo);
        caracteres += coste;
    }

    if (!camposFinales.length) return [];

    const descripcion =
        `Información publicada entre el ${formatearFecha(periodo.inicio)} ` +
        `y el ${formatearFecha(periodo.fin)}. ` +
        "Cambios agrupados por tema para evitar noticias repetidas.";

    const embed = new EmbedBuilder()
        .setColor(COLORES.principal)
        .setTitle("📰 RUSTLOGIX | Novedades de Rust")
        .setDescription(descripcion)
        .addFields(camposFinales)
        .setFooter({
            text: "RustLogix • Facepunch Devblog, Changelog y Staging"
        })
        .setTimestamp();

    return [embed];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("updates")
        .setDescription("Consulta las novedades recientes de Rust"),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            const periodo = obtenerPeriodoActual();

            console.log("🔎 RustLogix: iniciando consulta de novedades...");
            console.log(
                `📅 Período: ${periodo.inicioISO} hasta ${periodo.finISO}`
            );

            const resultados = await Promise.allSettled([
                obtenerDevblog(periodo),
                obtenerCambiosOficiales(periodo),
                obtenerStaging(periodo)
            ]);

            const cambios = [];

            const nombres = [
                "Devblog",
                "Changelog",
                "Staging"
            ];

            resultados.forEach((resultado, indice) => {
                console.log(
                    `${nombres[indice]}: ${resultado.status}`
                );

                if (resultado.status === "fulfilled") {
                    cambios.push(...resultado.value);
                } else {
                    console.error(
                        `Error en ${nombres[indice]}:`,
                        resultado.reason?.message
                    );
                }
            });

            console.log(
                `📊 Cambios fechados encontrados: ${cambios.length}`
            );

            if (!cambios.length) {
                await interaction.editReply({
                    content:
                        "ℹ️ No encontré cambios relevantes con fecha verificable dentro del período " +
                        `**${periodo.inicioISO} al ${periodo.finISO}**.\n\n` +
                        "No se han utilizado noticias sin fecha para evitar presentar información antigua como nueva."
                });
                return;
            }

            const textosTraducidos = await traducirTextos(
                cambios.map(cambio => cambio.texto)
            );

            cambios.forEach((cambio, indice) => {
                cambio.texto =
                    textosTraducidos[indice] || cambio.texto;
            });

            const grupos = agruparCambios(cambios);

            // Ordenamos por cantidad de menciones, para destacar
            // los temas con más información disponible.
            grupos.sort((a, b) =>
                b.fragmentos.length - a.fragmentos.length
            );

            console.log(
                `🧩 Temas agrupados: ${grupos.length}`
            );

            const embeds = crearEmbeds(grupos, periodo);

            if (!embeds.length) {
                await interaction.editReply({
                    content:
                        "ℹ️ Encontré referencias, pero no pude preparar novedades válidas para mostrar."
                });
                return;
            }

            await interaction.editReply({
                embeds
            });

            console.log(
                `✅ /updates finalizado: ${cambios.length} referencias agrupadas en ${grupos.length} temas.`
            );
        } catch (error) {
            console.error("❌ ERROR COMPLETO EN /updates:");
            console.error(error.stack || error);

            await interaction.editReply({
                content:
                    "❌ No pude consultar las novedades de Rust. Inténtalo nuevamente más tarde."
            });
        }
    }
};
