const {
    SlashCommandBuilder,
    EmbedBuilder,
    PermissionFlagsBits,
    ChannelType
} = require("discord.js");

const Birthday =
    require("../models/Birthday");

const BirthdayConfig =
    require("../models/BirthdayConfig");

// ============================================================
// CONFIGURACIÓN
// ============================================================

const MESES = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre"
];

// ============================================================
// FECHA Y HORA DE CHILE
// ============================================================

const ZONA_HORARIA = "America/Santiago";

function obtenerFechaChile() {
    const partes = new Intl.DateTimeFormat("en-GB", {
        timeZone: ZONA_HORARIA,
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    }).formatToParts(new Date());

    const obtenerParte = (tipo) =>
        Number(partes.find(parte => parte.type === tipo).value);

    return {
        dia: obtenerParte("day"),
        mes: obtenerParte("month"),
        anio: obtenerParte("year")
    };
}

// ============================================================
// VALIDAR FECHA
// ============================================================

function fechaValida(
    dia,
    mes,
    anio = 2000
) {
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));

    return (
        fecha.getUTCFullYear() === anio &&
        fecha.getUTCMonth() === mes - 1 &&
        fecha.getUTCDate() === dia
    );
}

// ============================================================
// CALCULAR PRÓXIMO CUMPLEAÑOS
// ============================================================

function calcularProximoCumpleanos(
    dia,
    mes
) {
    const hoyChile = obtenerFechaChile();

    // Se usan fechas UTC como calendario, no como hora real.
    // Así cada día se cuenta correctamente sin depender del servidor Render.
    const hoy = Date.UTC(
        hoyChile.anio,
        hoyChile.mes - 1,
        hoyChile.dia
    );

    let anioProximo = hoyChile.anio;
    let proximo = Date.UTC(anioProximo, mes - 1, dia);

    if (proximo < hoy) {
        anioProximo += 1;
        proximo = Date.UTC(anioProximo, mes - 1, dia);
    }

    const dias = Math.round((proximo - hoy) / 86400000);

    return {
        fecha: new Date(proximo),
        dias
    };
}

// ============================================================
// FORMATEAR TIEMPO
// ============================================================

function textoDias(
    dias
) {

    if (dias === 0) {
        return "🎂 **¡Hoy!**";
    }

    if (dias === 1) {
        return "🎈 mañana";
    }

    return `en ${dias} días`;
}

// ============================================================
// COMANDO
// ============================================================

module.exports = {

    data:
        new SlashCommandBuilder()

            .setName("cumpleanos")

            .setDescription(
                "Sistema de cumpleaños de RustLogix"
            )

            // =================================================
            // REGISTRAR
            // =================================================

            .addSubcommand(
                subcommand =>

                    subcommand

                        .setName("registrar")

                        .setDescription(
                            "Registra o actualiza un cumpleaños"
                        )

                        // =====================================
                        // DÍA
                        // =====================================

                        .addIntegerOption(
                            option =>

                                option

                                    .setName("dia")

                                    .setDescription(
                                        "Día del cumpleaños"
                                    )

                                    .setRequired(true)

                                    .setMinValue(1)

                                    .setMaxValue(31)
                        )

                        // =====================================
                        // MES
                        // =====================================

                        .addIntegerOption(
                            option =>

                                option

                                    .setName("mes")

                                    .setDescription(
                                        "Mes del cumpleaños"
                                    )

                                    .setRequired(true)

                                    .setMinValue(1)

                                    .setMaxValue(12)
                        )

                        // =====================================
                        // NOMBRE
                        // =====================================

                        .addStringOption(
                            option =>

                                option

                                    .setName("usuario")

                                    .setDescription(
                                        "Nombre de la persona"
                                    )

                                    .setRequired(true)

                                    .setMaxLength(100)
                        )

                        // =====================================
                        // AÑO
                        // =====================================

                        .addIntegerOption(
                            option =>

                                option

                                    .setName("año")

                                    .setDescription(
                                        "Año de nacimiento (opcional)"
                                    )

                                    .setRequired(false)

                                    .setMinValue(1900)

                                    .setMaxValue(
                                        obtenerFechaChile().anio
                                    )
                        )
            )

            // =================================================
            // ELIMINAR
            // =================================================

            .addSubcommand(
                subcommand =>

                    subcommand

                        .setName("eliminar")

                        .setDescription(
                            "Elimina un cumpleaños registrado"
                        )

                        .addStringOption(
                            option =>

                                option

                                    .setName("usuario")

                                    .setDescription(
                                        "Nombre de la persona"
                                    )

                                    .setRequired(true)

                                    .setMaxLength(100)
                        )
            )

            // =================================================
            // LISTA
            // =================================================

            .addSubcommand(
                subcommand =>

                    subcommand

                        .setName("lista")

                        .setDescription(
                            "Muestra los próximos cumpleaños"
                        )
            )

            // =================================================
            // HOY
            // =================================================

            .addSubcommand(
                subcommand =>

                    subcommand

                        .setName("hoy")

                        .setDescription(
                            "Muestra quién cumple años hoy"
                        )
            )

            // =================================================
            // CONFIGURAR
            // =================================================

            .addSubcommand(
                subcommand =>

                    subcommand

                        .setName("configurar")

                        .setDescription(
                            "Configura el canal de cumpleaños"
                        )

                        .addChannelOption(
                            option =>

                                option

                                    .setName("canal")

                                    .setDescription(
                                        "Canal donde se enviarán las felicitaciones"
                                    )

                                    .addChannelTypes(
                                        ChannelType.GuildText
                                    )

                                    .setRequired(true)
                        )
            ),

    // =========================================================
    // EXECUTE
    // =========================================================

    async execute(
        interaction
    ) {

        if (!interaction.guild) {

            return interaction.reply({
                content:
                    "❌ Este comando solo puede utilizarse dentro de un servidor.",

                ephemeral:
                    true
            });

        }

        const subcommand =
            interaction.options.getSubcommand();

        // =====================================================
        // REGISTRAR
        // =====================================================

        if (
            subcommand ===
            "registrar"
        ) {

            const dia =
                interaction.options.getInteger(
                    "dia"
                );

            const mes =
                interaction.options.getInteger(
                    "mes"
                );

            const anio =
                interaction.options.getInteger(
                    "año"
                );

            const nombre =
                interaction.options.getString(
                    "usuario"
                );

            // ================================================
            // VALIDAR NOMBRE
            // ================================================

            const nombreLimpio =
                nombre
                    ? nombre.trim()
                    : "";

            if (!nombreLimpio) {

                return interaction.reply({
                    content:
                        "❌ Debes indicar el nombre de la persona.",

                    ephemeral:
                        true
                });

            }

            // ================================================
            // VALIDAR FECHA
            // ================================================

            const anioValidacion =
                anio ||
                2000;

            if (
                !fechaValida(
                    dia,
                    mes,
                    anioValidacion
                )
            ) {

                return interaction.reply({
                    content:
                        "❌ La fecha indicada no es válida.",

                    ephemeral:
                        true
                });

            }

            // ================================================
            // VALIDAR AÑO DE NACIMIENTO
            // ================================================

            if (anio) {

                const hoyChile = obtenerFechaChile();
                const fechaNacimiento = Date.UTC(anio, mes - 1, dia);
                const hoy = Date.UTC(
                    hoyChile.anio,
                    hoyChile.mes - 1,
                    hoyChile.dia
                );

                if (fechaNacimiento > hoy) {

                    return interaction.reply({
                        content:
                            "❌ La fecha de nacimiento no puede estar en el futuro.",

                        ephemeral:
                            true
                    });

                }

            }

            // ================================================
            // GUARDAR
            // ================================================

            try {

                const existente =
                    await Birthday.findOne({

                        guildId:
                            interaction.guild.id,

                        nombre:
                            nombreLimpio

                    });

                if (existente) {

                    existente.dia =
                        dia;

                    existente.mes =
                        mes;

                    existente.anio =
                        anio ||
                        null;

                    existente.ultimoAnioFelicitado =
                        null;

                    await existente.save();

                } else {

                    await Birthday.create({

                        guildId:
                            interaction.guild.id,

                        nombre:
                            nombreLimpio,

                        dia,

                        mes,

                        anio:
                            anio ||
                            null,

                        ultimoAnioFelicitado:
                            null

                    });

                }

                // ============================================
                // EMBED DE CONFIRMACIÓN
                // ============================================

                const embed =
                    new EmbedBuilder()

                        .setColor(
                            0xFF69B4
                        )

                        .setTitle(
                            "🎂 Cumpleaños registrado"
                        )

                        .setDescription(
                            `El cumpleaños de **${nombreLimpio}** se ha guardado correctamente.`
                        )

                        .addFields(

                            {
                                name:
                                    "📅 Fecha",

                                value:
                                    `${dia} de ${MESES[mes - 1]}`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    "🎈 Año",

                                value:
                                    anio
                                        ? String(anio)
                                        : "No indicado",

                                inline:
                                    true
                            }

                        )

                        .setFooter({
                            text:
                                "RustLogix • Cumpleaños"
                        })

                        .setTimestamp();

                return interaction.reply({
                    embeds: [
                        embed
                    ],

                    ephemeral:
                        true
                });

            } catch (error) {

                console.error(
                    "❌ Error registrando cumpleaños:",
                    error
                );

                return interaction.reply({
                    content:
                        "❌ Ocurrió un error guardando el cumpleaños.",

                    ephemeral:
                        true
                });

            }

        }

        // =====================================================
        // ELIMINAR
        // =====================================================

        if (
            subcommand ===
            "eliminar"
        ) {

            const nombre =
                interaction.options.getString(
                    "usuario"
                );

            const nombreLimpio =
                nombre
                    ? nombre.trim()
                    : "";

            if (!nombreLimpio) {

                return interaction.reply({
                    content:
                        "❌ Debes indicar el nombre de la persona.",

                    ephemeral:
                        true
                });

            }

            try {

                const eliminado =
                    await Birthday.findOneAndDelete({

                        guildId:
                            interaction.guild.id,

                        nombre:
                            nombreLimpio

                    });

                if (!eliminado) {

                    return interaction.reply({
                        content:
                            `❌ No existe ningún cumpleaños registrado para **${nombreLimpio}**.`,

                        ephemeral:
                            true
                    });

                }

                return interaction.reply({
                    content:
                        `🗑️ El cumpleaños de **${nombreLimpio}** ha sido eliminado correctamente.`,

                    ephemeral:
                        true
                });

            } catch (error) {

                console.error(
                    "❌ Error eliminando cumpleaños:",
                    error
                );

                return interaction.reply({
                    content:
                        "❌ Ocurrió un error eliminando el cumpleaños.",

                    ephemeral:
                        true
                });

            }

        }

        // =====================================================
        // CONFIGURAR CANAL
        // =====================================================

        if (
            subcommand ===
            "configurar"
        ) {

            if (
                !interaction.member.permissions.has(
                    PermissionFlagsBits.ManageGuild
                )
            ) {

                return interaction.reply({
                    content:
                        "❌ Necesitas el permiso **Gestionar servidor** para configurar los cumpleaños.",

                    ephemeral:
                        true
                });

            }

            const canal =
                interaction.options.getChannel(
                    "canal"
                );

            try {

                await BirthdayConfig.findOneAndUpdate(

                    {
                        guildId:
                            interaction.guild.id
                    },

                    {
                        guildId:
                            interaction.guild.id,

                        channelId:
                            canal.id
                    },

                    {
                        upsert:
                            true,

                        new:
                            true,

                        setDefaultsOnInsert:
                            true
                    }

                );

                const embed =
                    new EmbedBuilder()

                        .setColor(
                            0x57F287
                        )

                        .setTitle(
                            "🎂 Cumpleaños configurados"
                        )

                        .setDescription(
                            `Las felicitaciones automáticas se enviarán en ${canal}.`
                        )

                        .setFooter({
                            text:
                                "RustLogix • Cumpleaños"
                        })

                        .setTimestamp();

                return interaction.reply({
                    embeds: [
                        embed
                    ],

                    ephemeral:
                        true
                });

            } catch (error) {

                console.error(
                    "❌ Error configurando cumpleaños:",
                    error
                );

                return interaction.reply({
                    content:
                        "❌ Ocurrió un error configurando el canal.",

                    ephemeral:
                        true
                });

            }

        }

        // =====================================================
        // HOY
        // =====================================================

        if (
            subcommand ===
            "hoy"
        ) {

            try {

                const hoyChile = obtenerFechaChile();
                const dia = hoyChile.dia;
                const mes = hoyChile.mes;

                const cumpleaños =
                    await Birthday.find({

                        guildId:
                            interaction.guild.id,

                        dia,

                        mes

                    });

                if (
                    cumpleaños.length ===
                    0
                ) {

                    return interaction.reply({
                        content:
                            "🎂 Hoy no hay ningún cumpleaños registrado."
                    });

                }

                const personas =
                    cumpleaños

                        .map(
                            cumple =>
                                `🎈 **${cumple.nombre}**`
                        )

                        .join(
                            "\n"
                        );

                const embed =
                    new EmbedBuilder()

                        .setColor(
                            0xFF69B4
                        )

                        .setTitle(
                            "🎂 Cumpleaños de hoy"
                        )

                        .setDescription(
                            personas
                        )

                        .setFooter({
                            text:
                                "RustLogix • Cumpleaños"
                        })

                        .setTimestamp();

                return interaction.reply({
                    embeds: [
                        embed
                    ]
                });

            } catch (error) {

                console.error(
                    "❌ Error consultando cumpleaños de hoy:",
                    error
                );

                return interaction.reply({
                    content:
                        "❌ Ocurrió un error consultando los cumpleaños.",

                    ephemeral:
                        true
                });

            }

        }

        // =====================================================
        // LISTA
        // =====================================================

        if (
            subcommand ===
            "lista"
        ) {

            try {

                const cumpleaños =
                    await Birthday.find({

                        guildId:
                            interaction.guild.id

                    });

                if (
                    cumpleaños.length ===
                    0
                ) {

                    return interaction.reply({
                        content:
                            "🎂 Todavía no hay cumpleaños registrados en este servidor."
                    });

                }

                const lista =
                    cumpleaños

                        .map(
                            cumple => {

                                const proximo =
                                    calcularProximoCumpleanos(
                                        cumple.dia,
                                        cumple.mes
                                    );

                                return {

                                    ...cumple.toObject(),

                                    dias:
                                        proximo.dias,

                                    fecha:
                                        proximo.fecha

                                };

                            }
                        )

                        .sort(
                            (a, b) =>
                                a.dias -
                                b.dias
                        );

                // Discord limita la descripción del embed.
                // Mostramos los próximos 25.

                const proximos =
                    lista.slice(
                        0,
                        25
                    );

                const texto =
                    proximos

                        .map(
                            cumple => {

                                return (
                                    `🎈 **${cumple.nombre}**\n` +
                                    `📅 ${cumple.dia} de ${MESES[cumple.mes - 1]} — ` +
                                    `${textoDias(cumple.dias)}`
                                );

                            }
                        )

                        .join(
                            "\n\n"
                        );

                const embed =
                    new EmbedBuilder()

                        .setColor(
                            0xFF69B4
                        )

                        .setTitle(
                            "🎂 Próximos cumpleaños"
                        )

                        .setDescription(
                            texto
                        )

                        .setFooter({

                            text:
                                `RustLogix • ${cumpleaños.length} cumpleaños registrados`

                        })

                        .setTimestamp();

                return interaction.reply({
                    embeds: [
                        embed
                    ]
                });

            } catch (error) {

                console.error(
                    "❌ Error mostrando cumpleaños:",
                    error
                );

                return interaction.reply({
                    content:
                        "❌ Ocurrió un error consultando los cumpleaños.",

                    ephemeral:
                        true
                });

            }

        }

    }

};