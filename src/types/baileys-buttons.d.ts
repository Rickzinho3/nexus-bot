declare module "baileys-buttons" {
    import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

    export interface InteractiveButton {
        name: string;
        buttonParamsJson: string;
    }

    export interface QuickReplyButton {
        id: string;
        displayText: string;
    }

    export interface UrlButton {
        displayText: string;
        url: string;
    }

    export interface CopyButton {
        displayText: string;
        copyCode: string;
    }

    export interface CallButton {
        displayText: string;
        phoneNumber: string;
    }

    export interface SendInteractiveOptions {
        text: string;
        footer?: string;
        title?: string;
        buttons: InteractiveButton[];
        quoted?: WAMessage;
        ai?: boolean;
    }

    export interface SendButtonsOptions {
        text: string;
        footer?: string;
        title?: string;
        buttons: QuickReplyButton[];
        quoted?: WAMessage;
        ai?: boolean;
    }

    export interface SendUrlButtonsOptions {
        text: string;
        footer?: string;
        title?: string;
        buttons: UrlButton[];
        quoted?: WAMessage;
        ai?: boolean;
    }

    export interface SendCopyButtonsOptions {
        text: string;
        footer?: string;
        title?: string;
        buttons: CopyButton[];
        quoted?: WAMessage;
        ai?: boolean;
    }

    export interface SendCallButtonsOptions {
        text: string;
        footer?: string;
        title?: string;
        buttons: CallButton[];
        quoted?: WAMessage;
        ai?: boolean;
    }

    export function sendInteractive(
        sock: WASocket,
        jid: string,
        options: SendInteractiveOptions,
    ): Promise<unknown>;

    export function sendButtons(
        sock: WASocket,
        jid: string,
        options: SendButtonsOptions,
    ): Promise<unknown>;

    export function sendUrlButtons(
        sock: WASocket,
        jid: string,
        options: SendUrlButtonsOptions,
    ): Promise<unknown>;

    export function sendCallButtons(
        sock: WASocket,
        jid: string,
        options: SendCallButtonsOptions,
    ): Promise<unknown>;

    export function sendCopyButtons(
        sock: WASocket,
        jid: string,
        options: SendCopyButtonsOptions,
    ): Promise<unknown>;

    export function quickReply(id: string, displayText: string): InteractiveButton;

    export function ctaUrl(displayText: string, url: string): InteractiveButton;

    export function ctaCopy(displayText: string, copyCode: string): InteractiveButton;

    export function ctaCall(displayText: string, phoneNumber: string): InteractiveButton;
}
