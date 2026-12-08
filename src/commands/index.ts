import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Command } from "./types.js";

const currentFile = fileURLToPath(import.meta.url);
const commandsDirectory = path.dirname(currentFile);

const commands = new Map<string, Command>();

async function findCommandFiles(directory: string): Promise<string[]> {
    const entries = await readdir(directory, {
        withFileTypes: true,
    });

    const files: string[] = [];

    for (const entry of entries) {
        const fullPath = path.join(directory, entry.name);

        if (entry.isDirectory()) {
            files.push(...(await findCommandFiles(fullPath)));
            continue;
        }

        if (
            entry.isFile() &&
            entry.name.endsWith(".ts") &&
            !entry.name.endsWith(".d.ts") &&
            !entry.name.endsWith(".test.ts") &&
            entry.name !== "index.ts" &&
            entry.name !== "types.ts"
        ) {
            files.push(fullPath);
        }
    }

    return files;
}

export async function loadCommands() {
    const files = await findCommandFiles(commandsDirectory);

    for (const file of files) {
        try {
            const module = await import(pathToFileURL(file).href);
            const command: Command | undefined =
                module.default ?? Object.values(module)[0];

            if (
                !command ||
                typeof command !== "object" ||
                typeof command.name !== "string" ||
                typeof command.execute !== "function"
            ) {
                console.warn(
                    `[COMMANDS] Arquivo ignorado (sem comando válido): ${file}`,
                );
                continue;
            }

            commands.set(command.name, command);

            if (Array.isArray(command.aliases)) {
                for (const alias of command.aliases) {
                    if (typeof alias === "string" && alias.trim() !== "") {
                        commands.set(alias, command);
                    }
                }
            }
        } catch (error) {
            console.error(
                `[COMMANDS] Erro ao carregar comando ${file}:`,
                error,
            );
        }
    }

    console.log(`[COMMANDS] ${commands.size} comandos carregados.`);
}

export function getCommand(name: string): Command | undefined {
    return commands.get(name);
}

export function getAllCommands(): Command[] {
    return Array.from(new Map(commands.values().map((command) => [command.name, command])).values());
}
