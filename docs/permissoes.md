# Permissões — Nexus Bot

## Níveis

| Nível | Quem pode executar |
| --- | --- |
| `owner` | Só o dono do bot (número em `ADMIN_NUMBER` / `ADMIN_NUMBERS`). |
| `admin` | Admin do grupo ou o dono. |
| `public` | Qualquer participante (ou comandos sem `permission`). |

## Configuração

No `.env` do servidor:

```env
ADMIN_NUMBER=5511999999999
# Vários números:
# ADMIN_NUMBERS=5511999999999,5511888888888
```

Só o número em `ADMIN_NUMBER` vale como dono. O número do bot **não** conta como dono. Se `ADMIN_NUMBER` não estiver configurado, ninguém é reconhecido como dono.

## Como testar

```bash
pnpm test
```

E, num grupo de testes: `.owner` do seu número confirma; `.owner` de outro número é negado; `.tagall` de um admin do grupo executa; `.ban` de um admin (que não é dono) é negado.
