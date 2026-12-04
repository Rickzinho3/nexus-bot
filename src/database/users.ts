import { pool } from "./index.js";

export interface User {
    name: string;
    email: string;
}

export async function getAllUsers(): Promise<User[]> {
    const result = await pool.query<User>(
        `SELECT name, email
         FROM public."user"
         ORDER BY name ASC`,
    );

    return result.rows;
}