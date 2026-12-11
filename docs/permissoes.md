# Permissões — Nexus Bot

## Níveis

| Nível | Quem pode executar |
| --- | --- |
| `admin` | Admin (`admin`) ou criador (`superadmin`) do grupo. O número do bot também conta como admin. |
| `public` | Qualquer participante (ou comandos sem `permission`). |

Não existe mais validação de dono do bot: não há nível `owner`, nem variável `ADMIN_NUMBER`. Os comandos de administração (`.ban`, `.warn`, `.unwarn`, `.warnings`, `.group`, `.members`, `.users`, `.tagall`, `.mute`, `.desmute`, `.mutados`, `.promote`, `.demote`) exigem apenas ser admin ou criador do grupo.

## Como testar

```bash
npm test
```

E, num grupo de testes: `.tagall` de um admin do grupo executa; `.ban` de um membro comum é negado; `.menu admin` de um admin mostra a categoria, de um membro comum é negado.
