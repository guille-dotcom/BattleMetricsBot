
require("dotenv").config();
const axios = require("axios");

const STEAM_API_BASE = "https://api.steampowered.com";

const steamClient = axios.create({
    baseURL: STEAM_API_BASE,
    timeout: 15000
});

// ============================================================
// REGISTRO DE ERRORES STEAM
// ============================================================

function registrarErrorSteam(nombre, error) {
    console.error(`❌ STEAM | ${nombre}`);

    console.error({
        status: error.response?.status || "Sin respuesta HTTP",
        mensaje: error.response?.data?.message || error.message,
        endpoint: error.config?.url || "Desconocido"
    });
}

// ============================================================
// PERFIL STEAM
// ============================================================

async function getSteamProfile(steamId) {
    const apiKey = process.env.STEAM_API_KEY;

    if (!apiKey) {
        console.error("❌ STEAM | Falta configurar STEAM_API_KEY");
        return null;
    }

    if (!/^\d{17}$/.test(String(steamId))) {
        console.error("❌ STEAM | SteamID64 inválido:", steamId);
        return null;
    }

    try {
        // ====================================================
        // 1. PERFIL DE STEAM
        // ====================================================

        let player;

        try {
            const response = await steamClient.get(
                "/ISteamUser/GetPlayerSummaries/v2/",
                {
                    params: {
                        key: apiKey,
                        steamids: steamId
                    }
                }
            );

            player = response.data?.response?.players?.[0];

        } catch (error) {
            registrarErrorSteam(
                "Error obteniendo el perfil",
                error
            );

            return null;
        }

        if (!player) {
            console.log(
                "⚠️ STEAM | No se encontró un perfil para:",
                steamId
            );

            return null;
        }

        // ====================================================
        // 2. FECHA DE CREACIÓN
        // ====================================================

        let timeCreatedSeconds = player.timecreated || null;

        if (!timeCreatedSeconds) {
            try {
                const steamDbRes = await axios.get(
                    `https://steamdb.info/api/calculator/?player=${steamId}`,
                    {
                        headers: {
                            "User-Agent": "Mozilla/5.0"
                        },
                        timeout: 5000
                    }
                );

                if (
                    steamDbRes.data?.success &&
                    steamDbRes.data?.data?.timecreated
                ) {
                    timeCreatedSeconds =
                        steamDbRes.data.data.timecreated;
                }

            } catch (error) {
                console.log(
                    "⚠️ STEAMDB | No se pudo obtener la fecha:",
                    error.message
                );
            }
        }

        let creationDateText = "No disponible";

        if (timeCreatedSeconds) {
            const fechaCreacion = new Date(
                timeCreatedSeconds * 1000
            );

            const diasTotales = Math.floor(
                (Date.now() - fechaCreacion.getTime()) /
                (1000 * 60 * 60 * 24)
            );

            creationDateText = `${diasTotales} días`;
        }

        // ====================================================
        // 3. BANEOS VAC / GAME BAN
        // ====================================================

        let vacBanned = false;
        let gameBansCount = 0;

        try {
            const bansResponse = await steamClient.get(
                "/ISteamUser/GetPlayerBans/v1/",
                {
                    params: {
                        key: apiKey,
                        steamids: steamId
                    }
                }
            );

            const banData =
                bansResponse.data?.players?.[0];

            if (banData) {
                vacBanned = Boolean(banData.VACBanned);

                gameBansCount =
                    Number(banData.NumberOfGameBans) || 0;
            }

        } catch (error) {
            registrarErrorSteam(
                "No se pudieron consultar los baneos",
                error
            );
        }

        // ====================================================
        // 4. HORAS DE RUST EN STEAM
        // ====================================================

        let rustHours = null;

        try {
            const gamesResponse = await steamClient.get(
                "/IPlayerService/GetOwnedGames/v1/",
                {
                    params: {
                        key: apiKey,
                        steamid: steamId,
                        include_appinfo: true
                    }
                }
            );

            const games =
                gamesResponse.data?.response?.games || [];

            const rust = games.find(
                game => Number(game.appid) === 252490
            );

            if (rust) {
                rustHours = (
                    Number(rust.playtime_forever) / 60
                ).toFixed(2);
            }

        } catch (error) {
            registrarErrorSteam(
                "No se pudieron consultar las horas de Rust",
                error
            );
        }

        // ====================================================
        // 5. RESULTADO
        // ====================================================

        return {
            steamId: String(steamId),

            name: player.personaname || "Desconocido",

            avatar: player.avatarfull || null,
            avatarfull: player.avatarfull || null,

            profile: player.profileurl || null,

            loccountrycode:
                player.loccountrycode || null,

            vacBanned,

            gameBansCount,

            rustHours,

            creationDate: creationDateText
        };

    } catch (error) {
        registrarErrorSteam(
            "Error general consultando Steam",
            error
        );

        return null;
    }
}

// ============================================================
// EXPORTACIONES
// ============================================================

module.exports = {
    getSteamProfile
};
