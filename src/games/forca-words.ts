// Banco de palavras do jogo da forca: 200 palavras em português, sem
// espaços, hífens ou nomes próprios, organizadas por categoria e por
// pool interno de dificuldade. A dificuldade é sorteada a cada partida
// e nunca é exibida no tabuleiro.

export type ForcaDifficulty = "facil" | "medio" | "dificil";

export interface ForcaWord {
    word: string;
    category: string;
    difficulty: ForcaDifficulty;
}

function bank(
    category: string,
    difficulty: ForcaDifficulty,
    words: string[],
): ForcaWord[] {
    return words.map((word) => ({ word, category, difficulty }));
}

export const FORCA_WORDS: ForcaWord[] = [
    // Animais
    ...bank("Animais", "facil", [
        "cavalo", "macaco", "zebra", "leão", "tigre", "urso", "pato",
    ]),
    ...bank("Animais", "medio", [
        "elefante", "girafa", "jacaré", "tartaruga", "borboleta",
        "esquilo", "coelho",
    ]),
    ...bank("Animais", "dificil", [
        "rinoceronte", "hipopótamo", "chimpanzé", "ornitorrinco",
        "salamandra", "libélula",
    ]),

    // Frutas
    ...bank("Frutas", "facil", [
        "maçã", "banana", "pera", "manga", "limão", "melão", "kiwi",
    ]),
    ...bank("Frutas", "medio", [
        "abacaxi", "morango", "laranja", "maracujá", "abacate",
        "pêssego", "cereja",
    ]),
    ...bank("Frutas", "dificil", [
        "jabuticaba", "tamarindo", "pitanga", "graviola", "carambola",
        "mangostão",
    ]),

    // Profissões
    ...bank("Profissões", "facil", [
        "médico", "ator", "juiz", "guarda", "piloto", "cantor", "pintor",
    ]),
    ...bank("Profissões", "medio", [
        "professor", "bombeiro", "dentista", "policial", "carteiro",
        "pedreiro", "garçom",
    ]),
    ...bank("Profissões", "dificil", [
        "arquiteto", "engenheiro", "veterinário", "eletricista",
        "bibliotecário", "fisioterapeuta",
    ]),

    // Objetos
    ...bank("Objetos", "facil", [
        "mesa", "livro", "chave", "copo", "porta", "óculos", "lápis",
    ]),
    ...bank("Objetos", "medio", [
        "cadeira", "tesoura", "relógio", "mochila", "garrafa", "espelho",
        "televisão",
    ]),
    ...bank("Objetos", "dificil", [
        "refrigerador", "ventilador", "calculadora", "microscópio",
        "telescópio", "liquidificador",
    ]),

    // Lugares
    ...bank("Lugares", "facil", [
        "praia", "parque", "escola", "igreja", "museu", "cinema", "hotel",
    ]),
    ...bank("Lugares", "medio", [
        "mercado", "hospital", "aeroporto", "fazenda", "castelo",
        "montanha", "floresta",
    ]),
    ...bank("Lugares", "dificil", [
        "biblioteca", "universidade", "observatório", "laboratório",
        "restaurante", "cemitério",
    ]),

    // Comidas
    ...bank("Comidas", "facil", [
        "arroz", "feijão", "pizza", "bolo", "sopa", "salada", "queijo",
    ]),
    ...bank("Comidas", "medio", [
        "macarrão", "lasanha", "panqueca", "churrasco", "tapioca",
        "cuscuz", "farofa",
    ]),
    ...bank("Comidas", "dificil", [
        "estrogonofe", "moqueca", "acarajé", "vatapá", "sarapatel",
        "escondidinho",
    ]),

    // Natureza
    ...bank("Natureza", "facil", [
        "árvore", "flor", "lago", "pedra", "nuvem", "chuva", "vento",
    ]),
    ...bank("Natureza", "medio", [
        "cachoeira", "vulcão", "deserto", "oceano", "geleira", "trovão",
        "relâmpago",
    ]),
    ...bank("Natureza", "dificil", [
        "constelação", "ecossistema", "biodiversidade", "fotossíntese",
        "península", "arquipélago",
    ]),

    // Transportes
    ...bank("Transportes", "facil", [
        "carro", "moto", "ônibus", "trem", "barco", "avião", "metrô",
    ]),
    ...bank("Transportes", "medio", [
        "bicicleta", "caminhão", "submarino", "veleiro", "carroça",
        "charrete", "triciclo",
    ]),
    ...bank("Transportes", "dificil", [
        "helicóptero", "motocicleta", "locomotiva", "transatlântico",
        "hidroavião", "dirigível",
    ]),

    // Esportes
    ...bank("Esportes", "facil", [
        "tênis", "judô", "boxe", "golfe", "vôlei", "surfe", "esqui",
    ]),
    ...bank("Esportes", "medio", [
        "futebol", "basquete", "natação", "ciclismo", "atletismo",
        "ginástica", "escalada",
    ]),
    ...bank("Esportes", "dificil", [
        "halterofilismo", "paraquedismo", "esgrima", "badminton",
        "triatlo", "pentatlo",
    ]),

    // Instrumentos
    ...bank("Instrumentos", "facil", [
        "piano", "flauta", "violão", "tambor", "harpa", "banjo", "gaita",
    ]),
    ...bank("Instrumentos", "medio", [
        "guitarra", "trompete", "clarinete", "saxofone", "bateria",
        "teclado", "violino",
    ]),
    ...bank("Instrumentos", "dificil", [
        "contrabaixo", "xilofone", "cavaquinho", "bandolim", "acordeão",
        "fagote",
    ]),
];
