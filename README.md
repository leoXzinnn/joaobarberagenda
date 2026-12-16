# João Barber — agendamento (Cloudflare Workers + D1)

## Publicar
1. `npm i -g wrangler && wrangler login`
2. `wrangler d1 create joao-barber-db` → copie o `database_id` para `wrangler.jsonc`
3. `wrangler d1 execute joao-barber-db --remote --file=schema.sql`
4. `wrangler secret put ADMIN_PASSWORD`  (senha do painel)
5. `wrangler secret put SESSION_SECRET`  (texto aleatório longo, ex.: 40+ caracteres)
6. Ajuste `WHATSAPP` em `wrangler.jsonc` (formato 55DDDNÚMERO)
7. `wrangler deploy`

Site do cliente: `/`  •  Painel do barbeiro: `/admin`
Regras, serviços e preços: topo de `src/index.js`.

## Atualização 2 (contato sem WhatsApp, consulta, folgas)
Banco já existente: rode os 3 comandos de `migration-2.sql` no Console do D1 (um por vez).
Banco novo: `schema.sql` já inclui tudo.

## Atualização 3
- Horários: seg–sáb 08:00–11:30 e 13:00–19:00 (intervalo bloqueado); domingo 07:00–13:00. Ajuste em `SCHEDULE` / `DEFAULT_BLOCKS` no topo de `src/index.js`.
- Instagram do barbeiro: variável `INSTAGRAM` em `wrangler.jsonc` (só o @, sem o "@").
- Não precisa mexer no banco (sem migração nova).

## Atualização 4
Sem migração de banco. Novos combos, Social + tintura (R$41), barba 30 min, cliente cancela na consulta, barbeiro exclui registros cancelados/faltou.

## Atualização 5
Folga/pausa em andamento bloqueia todo o agendamento no site (servidor recusa com erro 423). `LOCK_DURING_BREAK` em `src/index.js` faz o mesmo no intervalo de almoço (desligado por padrão). Sem migração de banco.
