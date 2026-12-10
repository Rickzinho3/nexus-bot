declare module "baileys-buttons" {
    import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

    export interface CopyButton {
        displayText: string;
        copyCode: string;
    }

    export interface SendCopyButtonsOptions {
        text: string;
        footer?: string;
        title?: string;
        buttons: CopyButton[];
        quoted?: WAMessage;
        ai?: boolean;
    }

    export function sendCopyButtons(
        sock: WASocket,
        jid: string,
        options: SendCopyButtonsOptions,
    ): Promise<unknown>;
}
