const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType
} = require("discord.js");

const RustDropsMonitor = require("../models/RustDropsMonitor");
const KickDropsMonitor = require("../models/KickDropsMonitor");

const {
    obtenerDropsOficiales,
    crearEmbedsDrops
} = require("../services/twitchDropsService");

const {
    obtenerDropsKick,
    crearEmbedsKickDrops,
    publicarRustDropsKick
} = require("../services/kickDropsService");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("drops")
        .setDescription("Consulta y configura los Drops oficiales de Rust")

        .addSubcommand(subcommand =>
            subcommand
                .setName("rust")
                .setDescription("Muestra los Twitch Drops oficiales de Facepunch")
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName("kick")
                .setDescription("Muestra los Kick Drops oficiales de Facepunch")
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName("configurar")
                .setDescription("Configura el canal de anuncios automáticos de Twitch Drops")
                .addChannelOption(option =>
                    option
                        .setName("canal")
                        .setDescription("Canal donde se publicarán y actualizarán los Drops")
                        .addChannelTypes(
                            ChannelType.GuildText,
                            ChannelType.GuildAnnouncement
                        )
                        .setRequired(true)
                )
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName("quitar-canal")
                .setDescription("Desactiva los anuncios automáticos de Twitch Drops")
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName("configurar-kick")
                .setDescription("Configura el canal de anuncios automáticos de Kick Drops")
                .addChannelOption(option =>
                    option
                        .setName("canal")
                        .setDescription("Canal donde se publicarán y actualizarán los Kick Drops")
                        .addChannelTypes(
                            ChannelType.GuildText,
                            ChannelType.GuildAnnouncement
                        )
                        .setRequired(true)
                )
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName("quitar-canal-kick")
                .setDescription("Desactiva los anuncios automáticos de Kick Drops")
        ),

    async execute(interaction) {
        const subcomando = interaction.options.getSubcommand();

        if (!interaction.guild) {
            return interaction.reply({
                content: "❌ Este comando debe usarse dentro de un servidor de Discord.",
                ephemeral: true
            });
        }

        // ====================================================
        // TWITCH DROPS - CONSULTA MANUAL
        // ====================================================
        if (subcomando === "rust") {
            await interaction.deferReply();

            try {
                const datos = await obtenerDropsOficiales();
                const embeds = crearEmbedsDrops(datos);

                if (!Array.isArray(embeds) || embeds.length === 0) {
                    return interaction.editReply({
                        content:
                            "ℹ️ No se encontraron Twitch Drops para mostrar.\n" +
                            "Fuente oficial: https://twitch.facepunch.com/",
                        embeds: []
                    });
                }

                console.log(
                    `🟣 /drops rust: publicando ${embeds.length} mensajes independientes`,
                    embeds.map(embed => embed.data?.title)
                );

                await interaction.editReply({
                    content: "",
                    embeds: [embeds[0]],
                    allowedMentions: { parse: [] }
                });

                for (let i = 1; i < embeds.length; i++) {
                    await interaction.followUp({
                        content: "",
                        embeds: [embeds[i]],
                        allowedMentions: { parse: [] }
                    });
                }

                console.log(`✅ /drops rust: publicados ${embeds.length} mensajes independientes`);
            } catch (error) {
                console.error("Error en /drops rust:", error);
                const mensaje =
                    "❌ No se pudieron leer o publicar los Twitch Drops oficiales. " +
                    "Inténtalo más tarde: https://twitch.facepunch.com/";

                if (interaction.replied || interaction.deferred) {
                    return interaction.followUp({ content: mensaje, ephemeral: true }).catch(() => null);
                }

                return interaction.reply({ content: mensaje, ephemeral: true });
            }

            return;
        }

        // ====================================================
        // KICK DROPS - CONSULTA MANUAL
        // ====================================================
        if (subcomando === "kick") {
            await interaction.deferReply();

            try {
                const datos = await obtenerDropsKick();
                const embeds = crearEmbedsKickDrops(datos);

                if (!Array.isArray(embeds) || embeds.length === 0) {
                    return interaction.editReply({
                        content:
                            "ℹ️ No se encontraron Kick Drops para mostrar.\n" +
                            "Fuente oficial: https://kick.facepunch.com/",
                        embeds: []
                    });
                }

                console.log(
                    `🟢 /drops kick: publicando ${embeds.length} recompensas`,
                    embeds.map(embed => embed.data?.title)
                );

                await interaction.editReply({
                    content: `🟢 **Kick Drops oficiales** — ${embeds.length} recompensa(s) encontrada(s).`,
                    embeds: [embeds[0]],
                    allowedMentions: { parse: [] }
                });

                for (let i = 1; i < embeds.length; i++) {
                    await interaction.followUp({
                        content: "",
                        embeds: [embeds[i]],
                        allowedMentions: { parse: [] }
                    });
                }

                console.log(`✅ /drops kick: publicadas ${embeds.length} recompensas en ${embeds.length} mensaje(s) independientes`);
            } catch (error) {
                console.error("Error en /drops kick:", error);
                const mensaje =
                    "❌ No se pudieron consultar los Kick Drops oficiales. " +
                    "Inténtalo más tarde: https://kick.facepunch.com/";

                if (interaction.replied || interaction.deferred) {
                    return interaction.followUp({ content: mensaje, ephemeral: true }).catch(() => null);
                }

                return interaction.reply({ content: mensaje, ephemeral: true });
            }

            return;
        }

        // ====================================================
        // PERMISOS DE CONFIGURACIÓN
        // ====================================================
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({
                content: "❌ Necesitas el permiso **Gestionar servidor** para cambiar esta configuración.",
                ephemeral: true
            });
        }

        // ====================================================
        // CONFIGURAR CANAL AUTOMÁTICO DE TWITCH
        // ====================================================
        if (subcomando === "configurar") {
            await interaction.deferReply({ ephemeral: true });

            try {
                const canal = interaction.options.getChannel("canal");

                if (!canal || !canal.isTextBased() || !canal.guild || canal.guild.id !== interaction.guild.id) {
                    return interaction.editReply("❌ Selecciona un canal de texto válido de este servidor.");
                }

                let monitor = await RustDropsMonitor.findOne({
                    guildId: interaction.guild.id
                });

                if (!monitor) {
                    monitor = new RustDropsMonitor({
                        guildId: interaction.guild.id,
                        channelId: canal.id,
                        messageId: null,
                        messageIds: [],
                        campaignSignature: null,
                        campaignName: null,
                        active: true
                    });
                } else if (monitor.channelId !== canal.id) {
                    monitor.channelId = canal.id;
                    monitor.messageId = null;
                    monitor.messageIds = [];
                    monitor.campaignSignature = null;
                    monitor.campaignName = null;
                    monitor.active = true;
                } else {
                    monitor.active = true;
                    if (!Array.isArray(monitor.messageIds)) {
                        monitor.messageIds = [];
                    }
                }

                await monitor.save();

                return interaction.editReply(
                    "✅ **Canal de Twitch Drops configurado.**\n\n" +
                    `📢 Canal: ${canal}\n` +
                    "🧩 Cada recompensa tendrá su propio mensaje.\n" +
                    "🔄 Revisión automática: cada 5 minutos.\n" +
                    "🟣 Fuente oficial: https://twitch.facepunch.com/\n\n" +
                    "RustLogix actualizará los mensajes existentes cuando cambien las recompensas."
                );
            } catch (error) {
                console.error("Error en /drops configurar:", error);
                return interaction.editReply("❌ No se pudo guardar la configuración del canal.");
            }
        }

        // ====================================================
        // QUITAR CANAL AUTOMÁTICO DE TWITCH
        // ====================================================
        if (subcomando === "quitar-canal") {
            await interaction.deferReply({ ephemeral: true });

            try {
                const resultado = await RustDropsMonitor.deleteOne({
                    guildId: interaction.guild.id
                });

                if (resultado.deletedCount === 0) {
                    return interaction.editReply(
                        "ℹ️ Este servidor no tiene un canal automático de Twitch Drops configurado."
                    );
                }

                return interaction.editReply(
                    "🔕 **Publicaciones automáticas de Twitch desactivadas.**\n\n" +
                    "RustLogix dejará de actualizar los Twitch Drops automáticamente.\n" +
                    "Los mensajes que ya estaban publicados no se eliminan.\n\n" +
                    "Puedes seguir usando `/drops rust` y `/drops kick` para consultar las recompensas oficiales."
                );
            } catch (error) {
                console.error("Error en /drops quitar-canal:", error);
                return interaction.editReply("❌ No se pudo quitar la configuración del canal.");
            }
        }

        // ====================================================
        // CONFIGURAR CANAL AUTOMÁTICO DE KICK
        // ====================================================
        if (subcomando === "configurar-kick") {
            await interaction.deferReply({ ephemeral: true });

            try {
                const canal = interaction.options.getChannel("canal");

                if (!canal || !canal.isTextBased() || !canal.guild || canal.guild.id !== interaction.guild.id) {
                    return interaction.editReply("❌ Selecciona un canal de texto válido de este servidor.");
                }

                let monitor = await KickDropsMonitor.findOne({
                    guildId: interaction.guild.id,
                    channelId: canal.id
                });

                if (!monitor) {
                    monitor = new KickDropsMonitor({
                        guildId: interaction.guild.id,
                        channelId: canal.id,
                        messageIds: [],
                        active: true,
                        creadoPor: interaction.user.id,
                        notificacionesStreamer: true
                    });
                } else {
                    monitor.active = true;
                    monitor.creadoPor = interaction.user.id;
                }

                await monitor.save();

                // Publica inmediatamente si existe una campaña activa.
                // Si no hay campaña, el monitor queda guardado y el chequeo
                // automático la publicará cuando aparezca.
                let mensajeEstado = "";
                try {
                    const publicado = await publicarRustDropsKick(canal, {
                        creadoPor: interaction.user.id
                    });

                    mensajeEstado = publicado
                        ? "📨 Se han publicado/actualizado los Kick Drops de la campaña activa."
                        : "ℹ️ No hay una campaña activa ahora. El monitor queda preparado y publicará automáticamente cuando haya Drops.";
                } catch (publicacionError) {
                    console.error("[Kick Drops] Error en publicación inicial:", publicacionError);
                    mensajeEstado =
                        "⚠️ El canal quedó configurado, pero no se pudo hacer la publicación inicial. " +
                        "El monitor automático volverá a intentarlo en su próxima revisión.";
                }

                return interaction.editReply(
                    "✅ **Canal de Kick Drops configurado.**\n\n" +
                    `📢 Canal: ${canal}\n` +
                    "🔄 Revisión automática: cada minuto.\n" +
                    "🟢 Fuente oficial: https://kick.facepunch.com/\n\n" +
                    mensajeEstado
                );
            } catch (error) {
                console.error("Error en /drops configurar-kick:", error);
                return interaction.editReply("❌ No se pudo guardar la configuración del canal de Kick.");
            }
        }

        // ====================================================
        // QUITAR CANAL AUTOMÁTICO DE KICK
        // ====================================================
        if (subcomando === "quitar-canal-kick") {
            await interaction.deferReply({ ephemeral: true });

            try {
                const resultado = await KickDropsMonitor.deleteMany({
                    guildId: interaction.guild.id
                });

                if (!resultado.deletedCount) {
                    return interaction.editReply(
                        "ℹ️ Este servidor no tiene canales automáticos de Kick Drops configurados."
                    );
                }

                return interaction.editReply(
                    "🔕 **Publicaciones automáticas de Kick Drops desactivadas.**\n\n" +
                    "RustLogix dejará de revisar y actualizar Kick Drops para este servidor.\n" +
                    "Los mensajes que ya estaban publicados no se eliminan."
                );
            } catch (error) {
                console.error("Error en /drops quitar-canal-kick:", error);
                return interaction.editReply("❌ No se pudo quitar la configuración automática de Kick.");
            }
        }
    }
};
