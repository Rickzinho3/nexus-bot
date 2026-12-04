import "dotenv/config";

const adminNumber = process.env.ADMIN_NUMBER;

if (!adminNumber) {
    throw new Error("ADMIN_NUMBER não está definido no arquivo .env");
}

export const config = {
    adminNumber,
};