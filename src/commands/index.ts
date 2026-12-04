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
            entry.name !== "index.ts" &&
            entry.name !== "types.ts"
        ) {
            files.push(fullPath);
        }
    }

    return files;
}

export async function loadCommands(): Promise<void> {
    commands.clear();

    const files = await findCommandFiles(commandsDirectory);

    for (const file of files) {
        const module = await import(pathToFileURL(file).href);
        const command = module.default as Command | undefined;

        if (!command?.name || typeof command.execute !== "function") {
            console.warn(`[COMMANDS] Arquivo ignorado: ${file}`);
            continue;
        }

        const names = [command.name, ...(command.aliases ?? [])];

        for (const name of names) {
            const normalizedName = name.toLowerCase();

            if (commands.has(normalizedName)) {
                throw new Error(
                    `Comando ou alias duplicado: ${normalizedName}`,
                );
            }

            commands.set(normalizedName, command);
        }

        console.log(`[COMMANDS] Carregado: ${command.name}`);
    }

    console.log(`[COMMANDS] ${files.length} arquivo(s) encontrado(s).`);
}

export function getCommand(name: string): Command | undefined {
    return commands.get(name.toLowerCase());
}

export function getAllCommands(): Command[] {
    return [...new Set(commands.values())];
}
