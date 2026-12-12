import { Command } from "../types.js";
import { getTargetJid } from "../../utils/target.js";
import { getCommandPrefix } from "../../database/settings.js";
import randomNumber from "../../utils/randomNumber.js";


const larpThemes = [
    {
        title: 'Anime / Personagem',
        larps: [
            'O indivíduo acredita que é protagonista de anime, mas sua maior batalha é levantar da cama.',
            'Acredita ter um poder oculto, mas não consegue desbloquear nem o próprio celular.',
            'Passa mais tempo treinando falas de personagem do que desenvolvendo uma personalidade.',
            'Acredita estar vivendo um arco de desenvolvimento, mas continua no episódio filler.',
            'Acha que tem uma transformação lendária, mas só muda a foto de perfil.',
            'Está esperando o momento certo para revelar seu verdadeiro poder, aparentemente desde 2018.'
        ]
    },
    {
        title: 'Sigma / Frio e Calculista',
        larps: [
            'O indivíduo acredita ser um lobo solitário, mas não consegue ficar cinco minutos sem mandar mensagem.',
            'Acredita ser frio e calculista, mas perde a postura quando recebe um "oi".',
            'Se considera uma ameaça silenciosa, mas ninguém sabe que ele existe.',
            'Acredita ser misterioso, mas só não tem assunto.',
            'Está vivendo na própria era sombria, com direito a playlist triste e nenhuma responsabilidade.',
            'Acredita que sua ausência será sentida, mas ninguém percebeu que saiu.'
        ]
    },
    {
        title: 'Milionário / Empresário',
        larps: [
            'O indivíduo acredita ser um empresário de sucesso, mas seu patrimônio inteiro cabe no saldo do Pix.',
            'Está vivendo uma vida de luxo imaginária, patrocinada pela criatividade.',
            'Acredita ser um investidor profissional, mas investe R$ 10 e acompanha a cotação de cinco em cinco minutos.',
            'Se considera CEO, mas sua única empresa é um grupo abandonado no WhatsApp.',
            'Fala de liberdade financeira, mas depende de pedir dinheiro emprestado.',
            'Acredita estar construindo um império, mas ainda não construiu nem uma rotina.'
        ]
    },
    {
        title: 'Maromba / Atleta',
        larps: [
            'O indivíduo acredita ser maromba, mas seu único levantamento é o da tampa da panela.',
            'Acredita ter um shape absurdo, mas só quando usa iluminação favorável.',
            'Se considera atleta profissional, mas fica cansado subindo uma escada.',
            'Está em fase de bulking há três anos e ninguém sabe onde está o músculo.',
            'Acredita que está no projeto verão, mas o verão já desistiu dele.',
            'Sua maior atividade física é trocar de posição na cadeira.'
        ]
    },
    {
        title: 'Hacker / Inteligência',
        larps: [
            'O indivíduo acredita ser hacker, mas precisa pesquisar como abrir o terminal.',
            'Acredita dominar a tecnologia, mas reinicia o roteador quando a internet cai.',
            'Se considera um gênio da programação, mas seu código só funciona quando ninguém olha.',
            'Acredita estar cinco passos à frente, mas ainda está procurando o primeiro.',
            'Se considera especialista em segurança digital, mas usa a mesma senha em tudo.',
            'Acredita que está hackeando o sistema, mas está apenas apertando F12.'
        ]
    },
    {
        title: 'Pegador / Conquistador',
        larps: [
            'O indivíduo acredita ser irresistível, mas até o corretor automático rejeita suas mensagens.',
            'Se considera um conquistador, mas seu único relacionamento estável é com o celular.',
            'Acredita ter várias opções, mas nenhuma delas sabe que ele existe.',
            'Se considera especialista em sedução, mas trava quando precisa manter uma conversa.',
            'Acredita ser o sonho de consumo, mas está em promoção há anos.',
            'Seu histórico amoroso parece uma página em branco com erros de carregamento.'
        ]
    },
    {
        title: 'Intelectual / Filósofo',
        larps: [
            'O indivíduo acredita ser um pensador profundo, mas não consegue explicar o próprio pensamento.',
            'Acredita enxergar além da sociedade, mas não enxerga nem as próprias responsabilidades.',
            'Se considera um filósofo moderno, mas suas reflexões vêm de vídeos de 15 segundos.',
            'Acredita ter uma inteligência incompreendida, mas talvez ninguém tenha entendido porque não fez sentido.',
            'Está questionando a existência enquanto não consegue responder uma mensagem.'
        ]
    }
];

function mention(jid: string): string {
    return `@${jid.split("@")[0]}`;
}

const larp: Command = {
    name: 'larp',
    description: 'Larpa o membro mencionado',
    usage: 'larp @membro',
    category: 'brincadeiras',
    aliases: ['larpar'],

    async execute({ userId, message, reply, args }){
        const targetJid = getTargetJid(message)

        if (!targetJid) {
            const prefix = await getCommandPrefix(userId);
            await reply(
                "❌ Mencione alguém para analisar o larp.\n\n" +
                    `Exemplo: ${prefix}larp @membro`,
            );
            return;
        }

        const larps = larpThemes[randomNumber(0, larpThemes.length)];
        const theme = larps.title[randomNumber(0, larpThemes.length)];
        const larp = larps.larps[randomNumber(0, larps.larps.length)];

        await reply(
            "🎭 ANÁLISE DE LARP" +
            `\n👤 Alvo: ${mention(targetJid)}` +
            `\n👀 ${theme}` +
            `\n\n📊 Larp: ${larp}`
        )
    }
}

export default larp;