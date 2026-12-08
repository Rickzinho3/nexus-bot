import type {
    GroupMetadata,
    WAMessage,
    WASocket,
} from "@whiskeysockets/baileys";

export type CommandPermission = "public" | "owner" | "admin";

export interface CommandContext {
    sock: WASocket;
    userId: string;
    jid: string;
    args: string[];
    message: WAMessage;
    reply(text: string, mentions?: string[]): Promise<void>;
    // Opcionais: o caminho de grupo pausado em messages.ts executa o
    // comando sem passar por aqui; o despachante principal os preenche.
    senderJid?: string;
    isOwner?: boolean;
    isGroupAdmin?: boolean;
    groupMeta?: GroupMetadata;
}

export interface Command {
    name: string;
    description: string;
    category: string;
    permission?: CommandPermission;
    aliases?: string[];

    execute(context: CommandContext): Promise<void>;
}
