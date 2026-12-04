import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

export type CommandPermission = "public" | "owner";

export interface CommandContext {
    sock: WASocket;
    userId: string;
    jid: string;
    args: string[];
    message: WAMessage;
    reply(text: string, mentions?: string[]): Promise<void>
}

export interface Command {
    name: string;
    description: string;
    category: string;
    permission?: CommandPermission;
    aliases?: string[];

    execute(context: CommandContext): Promise<void>;
}
