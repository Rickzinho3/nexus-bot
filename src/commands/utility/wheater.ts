import { Command } from "../types.js"

const API_KEY = process.env.WEATHER_API_KEY;

const clima: Command = {
    name: 'clima',
    description: 'Exibe o clima atual da cidade',
    category: 'utility',
    usage: 'clima',

    async execute({ sock, message, args, reply }){
        const city_name = args.join(" ");

        console.log("[DEBUG] cidade: " + city_name);

        if (!city_name.trim()){
            await reply("Digite o nome da cidade que deseja buscar o clima.");
            return;
        }

        if (!API_KEY){
            await reply("A chave da API não está configurada.");
            return;
        }

        try {
            const geocoding_res = await fetch(`http://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(city_name)}&limit=5&appid=${API_KEY}`);

            console.log("[DEBUG] Geoencoding: " + geocoding_res + geocoding_res.status)

            if (!geocoding_res.ok){
                throw new Error('Erro ao buscar localização.');
            }

            const geocoding_data = await geocoding_res.json();

            console.log("[DEBUG] Geoencoding data: " + geocoding_data)

            if (!geocoding_data.length()){
                await reply("Não encontrei nada nessa cidade.");
                return;
            }

            const { lat, lon, name, country } = geocoding_data[0];

            const weather_res = await fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metrics&appid=${API_KEY}`);

            console.log("[DEBUG] Weather: " + weather_res + weather_res.status)

            if (!weather_res.ok){
                throw new Error("Erro ao consultar o clima.");
            }

            const weather_data = await weather_res.json();

            console.log("[DEBUG] Weather data: " + weather_data + weather_data.status)

            await reply(
                `🌤️ *Clima em ${name}, ${country}*\n\n` +
                `🌡️ Temperatura: ${weather_data.main.temp}°C\n` +
                `🤔 Sensação térmica: ${weather_data.main.feels_like}°C\n` +
                `💧 Umidade: ${weather_data.main.humidity}%\n` +
                `☁️ Condição: ${weather_data.weather[0].description}`
            )
        } catch (error) {
            console.error("[CLIMA]", error);
            await reply("Não foi possível consultar o clima no momento.");
        }
    }
}

export default clima;