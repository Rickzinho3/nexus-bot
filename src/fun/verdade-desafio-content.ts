import randomNumber from "../utils/randomNumber.js";

/**
 * Bancos do /verdade, /desafio e /vod.
 *
 * Conteúdo leve e seguro: nada de expor, nada sexual, nada perigoso ou
 * ilegal e nada que humilhe. Desafio é para ser engraçado, não para
 * expor ninguém.
 */
export const VERDADE_QUESTIONS: string[] = [
    "qual foi a maior vergonha que você já passou?",
    "qual é o seu maior medo bobo?",
    "qual foi a coisa mais estranha que você já comeu?",
    "qual música você ouve escondido porque tem vergonha de admitir?",
    "qual foi a mentirinha mais boba que você já contou para sair de uma situação?",
    "se você ganhasse um dia sem nenhuma consequência, o que faria primeiro?",
    "qual é o seu talento mais inútil?",
    "qual foi o sonho mais estranho que você já teve?",
    "o que você faria se acordasse famoso amanhã?",
    "qual é a sua mania mais estranha?",
    "qual comida todo mundo ama, mas você não suporta?",
    "qual foi a última coisa que te fez rir até chorar?",
    "se pudesse trocar de lugar com alguém do grupo por um dia, quem seria?",
    "qual é o aplicativo que você mais usa e nunca admite?",
    "qual foi a compra mais inútil que você já fez?",
    "o que você faz quando está sozinho em casa e ninguém está vendo?",
    "qual é a sua lembrança mais engraçada da infância?",
    "se você fosse um animal, qual seria e por quê?",
    "qual superpoder você escolheria, mesmo sendo um bem inútil?",
    "qual foi a mensagem que você mandou para a pessoa errada?",
    "o que você nunca faria nem por um milhão de reais?",
    "qual é a sua opinião impopular sobre comida?",
    "qual foi o apelido mais engraçado que já te deram?",
    "se sua vida fosse um filme, qual seria o título?",
    "qual é a coisa mais aleatória que você sabe fazer?",
    "qual foi a desculpa mais criativa que você já inventou para faltar a algo?",
    "o que você guardaria se só pudesse ficar com três objetos?",
    "qual é o seu guilty pleasure de série ou filme?",
    "qual foi a coisa mais corajosa que você já fez?",
    "se pudesse jantar com qualquer personagem fictício, quem seria?",
    "qual é a sua maior vergonha no karaokê (ou seria)?",
    "o que você faz para fingir que está prestando atenção?",
    "qual foi o presente mais estranho que você já ganhou?",
    "se você tivesse que comer a mesma comida por um mês, qual escolheria?",
    "qual é a frase que você mais fala sem perceber?",
    "qual foi a última vez que você caiu ou tropeçou em público?",
    "o que você faria com um robô ajudante por um dia?",
    "qual é o seu recorde pessoal mais bobo?",
    "se pudesse apagar uma moda da história, qual seria?",
    "qual coisa simples te deixa feliz na hora?",
    "qual foi a pergunta mais difícil que já te fizeram?",
    "se você pudesse morar em qualquer lugar fictício, onde seria?",
    "qual é a sua teoria mais maluca sobre o grupo?",
    "o que você aprendeu do jeito mais difícil?",
];

export const DESAFIO_CHALLENGES: string[] = [
    "mande um áudio cantando o refrão da sua música favorita!",
    "fique 10 minutos sem mandar mensagem no grupo!",
    "mande uma figurinha que resuma o seu dia!",
    "escreva uma frase usando só emojis e deixe o grupo adivinhar!",
    "imite o som de um animal em um áudio de 5 segundos!",
    "conte uma piada ruim no grupo agora!",
    "mande uma foto de algo azul que esteja perto de você!",
    "fale a próxima mensagem rimando com a palavra \"grupo\"!",
    "diga três elogios sinceros para a última pessoa que falou no grupo!",
    "mande um áudio falando como um narrador de futebol por 10 segundos!",
    "escreva seu nome ao contrário sem errar!",
    "faça uma lista das suas 3 comidas favoritas em ordem de preferência!",
    "mande um emoji para cada pessoa online no grupo agora!",
    "invente um slogan engraçado para o grupo!",
    "conte em uma frase a história da sua vida até aqui!",
    "mande um áudio imitando uma propaganda de TV!",
    "escolha uma música e mande só o trecho mais famoso dela!",
    "faça uma declaração de amor para a sua comida favorita!",
    "mande a foto do objeto mais aleatório perto de você!",
    "escreva uma mensagem só com palavras que começam com a letra M!",
    "imite um robô em um áudio curto!",
    "diga qual seria seu nome de super-herói e seu poder inútil!",
    "mande um elogio exagerado para o admin do grupo!",
    "cante parabéns para alguém do grupo, mesmo sem ser aniversário!",
    "escreva um haicai (poema curtinho) sobre o grupo!",
    "mande um áudio contando de 1 até 10 o mais rápido que conseguir!",
    "descreva seu dia usando só nomes de filmes!",
    "invente uma dança e descreva os passos para o grupo!",
    "mande uma mensagem como se fosse um personagem de novela!",
    "diga três coisas que você levaria para uma ilha deserta e por quê!",
    "faça um desenho rápido em um papel e mande a foto!",
    "escreva uma carta de amor para o seu celular!",
    "mande um áudio falando com sotaque de outro estado!",
    "crie um apelido engraçado para cada admin do grupo!",
    "conte uma história inventada usando as palavras: banana, foguete e chinelo!",
    "mande a última foto da sua galeria que não tenha ninguém nela!",
    "fique uma rodada inteira do próximo jogo torcendo por todo mundo!",
    "escreva uma mensagem usando só letras maiúsculas como se estivesse gritando de alegria!",
    "imite o barulho de uma moto em um áudio!",
    "diga qual comida você seria e por quê!",
    "mande um áudio sussurrando um segredo bobo inventado!",
    "faça uma rima com o nome de alguém do grupo!",
    "descreva o grupo como se fosse um time de futebol!",
    "mande um emoji que represente cada dia da sua semana!",
];

export function pickVerdade(
    sortear: (min: number, max: number) => number = randomNumber,
): string {
    return VERDADE_QUESTIONS[sortear(0, VERDADE_QUESTIONS.length - 1)];
}

export function pickDesafio(
    sortear: (min: number, max: number) => number = randomNumber,
): string {
    return DESAFIO_CHALLENGES[sortear(0, DESAFIO_CHALLENGES.length - 1)];
}

export function verdadeMessage(targetJid: string, question: string): string {
    return `🗣️ *Verdade*\n\n@${targetJid.split("@")[0]}, ${question}`;
}

export function desafioMessage(targetJid: string, challenge: string): string {
    return `🎯 *Desafio*\n\n@${targetJid.split("@")[0]}, ${challenge}`;
}
