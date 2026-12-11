# Banco de dados do Nexus Bot

## Execução

O projeto `nexus-bot-central` deve ser migrado primeiro, pois cria a tabela
`public."user"`, usada como identidade pelos dois projetos. Depois execute:

```bash
psql "$NEXUS_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f migrations/001_initial_schema.sql
```

A migration é idempotente para instalações novas e pode ser auditada antes da
execução. Em produção, faça backup e execute uma migration por vez.

## Tabelas

| Tabela | Responsabilidade |
| --- | --- |
| `global_settings` | Nome, personalidade, prefixo e preferências do bot. |
| `groups` | Grupos sincronizados do WhatsApp e seu estado no dashboard. |
| `group_settings` | Gestão e recursos habilitados por grupo. |
| `moderation_settings` | Anti-link, anti-spam, limites e ações de moderação. |
| `welcome_settings` / `goodbye_settings` | Mensagens automáticas de entrada e saída. |
| `warning_settings` | Limites e ação de advertências. |
| `warning_records` | Histórico de advertências por participante. |
| `activity_logs` | Eventos exibidos no dashboard. |
| `group_message_stats` | Ranking de mensagens por grupo. |
| `muted_members` | Membros silenciados por `/mute`, cujas mensagens o bot apaga. |
| `group_marriages` | Casamentos das brincadeiras (`/casar`, `/casais`), um casal por linha e grupo. |
| `bot_status` | Estado online/offline e último heartbeat. |
| `whatsapp_sessions` | Estado persistido de cada sessão. |
| `whatsapp_auth_state` | Estado Baileys criptografado da sessão. |

As tabelas de identidade (`user`, `session`, `account` e `verification`) são
criadas pela migration do `nexus-bot-central`.

