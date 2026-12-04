// import type { Command } from "../types.js";
// import { sendButtons } from "baileys-buttons";

// const buttons: Command = {
//   name: "buttons",
//   description: "Testa botões interativos.",
//   category: "utility",

//   async execute({ sock, jid }) {
//     await sendButtons(sock, jid, {
//       title: "Nexus Bot",
//       text: "Olá! Escolha uma opção:",
//       footer: "Teste de mensagens interativas",
//       buttons: [
//         {
//           id: "nexus_info",
//           displayText: "Informações",
//         },
//         {
//           id: "nexus_commands",
//           displayText: "Comandos",
//         },
//         {
//           id: "nexus_about",
//           displayText: "Sobre o bot",
//         },
//       ],
//     });
//   },
// };

// export default buttons;