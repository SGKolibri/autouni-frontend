# Handoff — Backend AutoUni: controle de dispositivos, online/offline e WebSocket

> Cole o conteúdo abaixo (a partir de "## Contexto") numa sessão do Claude Code aberta em
> `~/Projects/autouni-backend`. O diagnóstico já foi feito contra os containers rodando
> (`autoUniApi` :10000, `autoUniDb` :5432, `autoUniMqtt` :1883) — cada item traz a evidência.

---

## Contexto

Você está no repositório `autouni-backend` (NestJS + Prisma + Postgres + MQTT + Socket.io).
O frontend (`autouni-frontend`, React + TS + MUI) consome esta API. Um diagnóstico
comparando os dois lados encontrou uma série de rotas ausentes, campos fantasma e
incompatibilidades de contrato que deixam **o controle de dispositivos e o WebSocket
inteiramente não-funcionais**. Sua tarefa é corrigir o backend.

Os containers estão rodando. Você pode e deve validar cada mudança contra a API real:

```bash
TOKEN=$(curl -s -X POST http://localhost:10000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@autouni.edu.br","password":"Admin@123"}' \
  | python3 -c 'import sys,json;print(json.load(sys.stdin)["accessToken"])')

# banco
docker exec autoUniDb psql -U postgres -d autounidb -c 'SELECT status, count(*) FROM "Device" GROUP BY status;'
```

Estado atual do banco: **977 devices** (234 `ON`, 743 `OFF`), todos com `mqttTopic`
preenchido, e **apenas 1 com `lastSeen` não-nulo**. Guarde esse número — ele explica
por que a heurística de "online" quebra tudo hoje.

### Conceito que precisa ficar correto no final

- **`status` (`ON` / `OFF` / `STANDBY` / `ERROR`)** = estado lógico/operacional do aparelho
  ("o relé está fechado").
- **`online`** = o aparelho é alcançável / falou com o broker MQTT recentemente
  ("o ESP32 está vivo").

São coisas independentes: um device pode estar `ON` e offline (ligado, mas incomunicável).
Hoje o backend mistura os dois — corrigir isso é o eixo central deste trabalho.

---

## Tarefas

### 1. Criar `POST /devices/:id/control` (rota não existe → 404)

O frontend chama essa rota em dois lugares (`RoomDetailPage.tsx:75` e `api.ts:519`), mas
ela nunca foi implementada. **Todo switch de dispositivo da aplicação está quebrado.**

Evidência:
```
$ curl -s -X POST http://localhost:10000/devices/fake-id/control -d '{"command":"toggle"}'
{"message":"Cannot POST /devices/fake-id/control","error":"Not Found","statusCode":404}
```

Implemente em `src/modules/devices/`:

- **DTO** `ControlDeviceDto` (`dto/control-device.dto.ts`), com `class-validator` + `@ApiProperty`:
  - `command: 'on' | 'off' | 'toggle'` (obrigatório, `@IsIn`)
  - `value?: DeviceStatus` (opcional — o frontend hoje manda o status alvo junto; aceite e
    trate como *hint*, mas **não confie**: `toggle` deve resolver a partir do estado atual no banco)
  - `temperature?: number`, `intensity?: number` (opcionais, repassados no payload MQTT)
- **Service** `DevicesService.control(id, dto)`:
  1. `findById(id)` (já lança `NotFoundException`)
  2. resolve o status alvo: `on`→`ON`, `off`→`OFF`, `toggle`→ inverte o `status` atual
     (qualquer coisa diferente de `ON` vira `ON`; isso resolve `STANDBY`/`ERROR` de forma previsível)
  3. **publica no MQTT**: `mqttService.publish(`${device.mqttTopic}/command`, { state, temperature?, intensity? })`
     — só se `device.mqttTopic` existir. O contrato do tópico `devices/{id}/command` já está
     documentado em `USO_backend.md:1327-1345` e é o que o exemplo do ESP32 consome.
  4. grava o status alvo no banco (ver decisão abaixo)
  5. emite o evento WebSocket (tarefa 7)
  6. retorna `{ ...device, pending: boolean }` — onde `pending = mqttService.isConnected() && !!device.mqttTopic`,
     significando "comando enviado, aguardando confirmação do hardware"

  **Decisão já tomada — não reabra:** grave o status alvo **otimisticamente** em vez de
  usar `STANDBY` como "comando em trânsito". Motivo: não há hardware real respondendo nos
  977 devices seeded, então um estado pendente nunca seria confirmado e a UI ficaria travada.
  A confirmação via MQTT (`handleStatusUpdate`, já existente) sobrescreve com a verdade quando
  o hardware existir. Deixe um comentário no código registrando esse tradeoff.

- **Injeção:** `MqttService` já é injetável em qualquer módulo (`MqttModule` é `@Global`).
  Use `AutomationsService` como precedente — ele já faz exatamente isso
  (`automations.service.ts:20` e `:178`). Não é preciso mexer em `devices.module.ts`.

### 2. Criar `POST /devices/bulk-control` (rota não existe → 404)

Chamada em `RoomDetailPage.tsx:144` ("Desligar todos") e `DevicesPage.tsx:64`
(ações em massa no grid). Ambas falham em silêncio hoje.

- Body: `{ deviceIds: string[], command: 'on' | 'off' | 'toggle' }`
- Reaproveite `control()` por device, sem abortar o lote no primeiro erro
- Resposta (contrato já documentado em `USO_backend.md:491-513`):
  ```json
  { "message": "...", "successCount": 3, "failedCount": 1, "failedDevices": ["uuid"] }
  ```
- **Atenção à ordem das rotas no controller:** `@Post('bulk-control')` precisa vir antes de
  qualquer rota `@Post(':id/...')` conflitante. O padrão já existe no arquivo — `@Get('stats')`
  está declarado antes de `@Get(':id')` (`devices.controller.ts:111` e `:163`). Siga isso.

### 3. `PUT /devices/:id/status` não publica no MQTT

Hoje essa rota (a única de controle que existe) só escreve no banco. `MqttService`
(`mqtt.service.ts:86-103`) apenas **assina** tópicos; o `publish()` público
(`mqtt.service.ts:201`) nunca é chamado a partir de mudança de status. Resultado:
o banco muda, a lâmpada não.

Faça `updateStatus` passar pelo mesmo caminho de publicação MQTT da tarefa 1.

### 4. Parar de falsificar `lastSeen` em escrita vinda da API

`devices.repository.ts:146-154` (`updateStatus`) faz `lastSeen: new Date()` junto com o
status. Como "online" é derivado de `lastSeen`, **ligar um device pela UI faz ele parecer
online** mesmo com o hardware fora da tomada — exatamente a confusão entre os dois conceitos
que este handoff quer eliminar.

Verificado ao vivo:
```
PUT /devices/{id}/status {"status":"ON"}  → lastSeen: "2026-09-02T23:27:40.339Z"  (= agora)
```

`lastSeen` deve ser atualizado **exclusivamente** no caminho originado em MQTT
(`mqtt.repository.ts`, via `handleStatusUpdate` / `handleOnlineStatus` / `handleEnergyReading`).
Escrita vinda de HTTP não é evidência de que o aparelho está vivo.

### 5. `PUT /devices/:id/online` é um no-op invertido

`devices.repository.ts:156-164` recebe o parâmetro `online` e **o descarta**; só faz
`lastSeen: new Date()`. Ou seja, marcar um device como offline o deixa online.

Verificado ao vivo:
```
PUT /devices/{id}/online {"online":false}  → lastSeen: "2026-09-02T23:27:40.353Z"  (= agora)
```

**Correção decidida:** adicione uma coluna explícita ao `schema.prisma`:

```prisma
online Boolean @default(false)
```

e passe a persistir o booleano de verdade. Razões: (a) o frontend já espera um campo
`online` no device (`DevicesPage.tsx:118` tem uma coluna `online` no grid, hoje sempre
"Offline"); (b) a heurística de 5 minutos está duplicada em dois lugares —
`devices.service.ts:76-81` e `RoomDetailPage.tsx:159-165` — e as duas dão a resposta
errada para 976 dos 977 devices.

Mantenha `lastSeen` como heartbeat (útil para exibir "última comunicação" e para um
job futuro que marque `online=false` por timeout), mas **`online` passa a ser a fonte
da verdade**. Atualize `getDeviceStats()` (`devices.service.ts:73-93`) para contar
`online`/`offline` pela coluna nova, não pela janela de 5 minutos.

Gere a migration (`npx prisma migrate dev --name add_device_online`) e rode o seed/backfill
que fizer sentido — sugestão: `online = ("lastSeen" IS NOT NULL)`.

### 6. `UpdateDeviceDto` tem campos fantasma que causam HTTP 500

`update-device.dto.ts` declara `powerRating`, `intensity`, `temperature`, `online` e `lastSeen`.
Nenhum desses (exceto `lastSeen`, e `online` depois da tarefa 5) é coluna do model `Device`.
`devices.repository.ts:105-132` remove apenas `room` do spread e joga o resto direto no
Prisma → erro de validação → 500.

Verificado ao vivo:
```
PUT /devices/{id} {"intensity":50}  → 500 Internal server error
PUT /devices/{id} {"online":true}   → 500 Internal server error
```

Isso é sério porque o frontend chama `updateDevice` com `Partial<Device>` (`api.ts:500`).
Corrija: no repository, separe os campos que são colunas dos que não são, e **mescle
`powerRating` / `intensity` / `temperature` dentro de `metadata`** (o `metadata` do seed já
usa `{ brand, power }`, então mantenha essa convenção). Nunca deixe um campo aceito pelo DTO
chegar cru no `prisma.device.update`.

### 7. WebSocket: os eventos nunca chegam (dois bugs independentes)

**7a — Auth do handshake.** `realtime.gateway.ts:26` lê `client.handshake.query?.token`,
mas o frontend envia `auth: { token }` (`useWebSocket.ts:59`), que no socket.io v4 chega em
`handshake.auth`. O gateway não acha o token e derruba a conexão na hora.

Verificado ao vivo com socket.io-client:
```
A) auth:{token}  (como o frontend faz) : conectou=true -> DESCONECTADO (io server disconnect)
B) query:{token} (como o gateway lê)   : conectou=true, ainda vivo=true
```

Corrija o gateway para aceitar **as duas formas**:
`const token = client.handshake.auth?.token ?? client.handshake.query?.token`.

**7b — Nomes de evento incompatíveis.** O backend emite com ponto, o frontend escuta com
dois-pontos. Nenhum listener jamais dispara:

| Backend emite | Frontend escuta |
|---|---|
| `device.status` (`mqtt.service.ts:156`) | `device:status` (`useWebSocket.ts:95`) |
| `device.online` (`mqtt.service.ts:170`) | `device:online` (`useWebSocket.ts:101`) |
| `energy.reading` (`mqtt.service.ts:191`) | `energy:update` (`useWebSocket.ts:122`) |
| — | `device:update` (`useWebSocket.ts:85`) |
| `mqtt.raw` (`mqtt.service.ts:122`) | — |

**Padronize em dois-pontos** (`device:status`, `device:online`, `energy:update`, `mqtt:raw`) —
é a convenção idiomática do socket.io e é o lado que já tem 5 listeners escritos. O payload
de `energy:update` precisa incluir `{ deviceId, power, energy, timestamp }` para casar com o
listener do frontend.

**7c — Emitir também nas mudanças via HTTP.** Hoje só o caminho MQTT emite. As rotas de
controle (tarefas 1, 2 e 3) devem emitir `device:status` também, senão a UI de outros
usuários não atualiza.

### 8. `GET /devices` ignora os filtros de query

`DevicesPage.tsx:57` monta `/devices?status=ON&type=AC`, mas `devices.controller.ts:107`
declara `findAll()` sem nenhum `@Query`, e o service faz `findMany` sem `where`. Os filtros
do grid não têm efeito nenhum no servidor.

Adicione `@Query('status')` e `@Query('type')` opcionais (validados contra os enums) e aplique
no `where` do Prisma. Mantenha a rota funcionando sem parâmetros.

---

## Requisitos gerais

- **Siga a arquitetura existente:** controller → service → repository, um arquivo por camada
  dentro de `src/modules/devices/`. Não introduza padrão novo.
- **Swagger:** todas as rotas novas com `@ApiOperation`, `@ApiResponse` e exemplos, no mesmo
  nível de detalhe das rotas atuais do `devices.controller.ts`.
- **Guards:** as rotas novas ficam sob `@UseGuards(AuthGuard)` como as demais. Considere se
  `bulk-control` deve exigir role — hoje nenhuma rota de device exige, então **não** invente
  restrição sem confirmar.
- **Testes:** `devices.service.spec.ts` já existe. Adicione cobertura para `control()`,
  `bulkControl()`, a resolução de `toggle` a partir de `STANDBY`/`ERROR`, e o caso
  `mqttTopic == null`. Rode a suíte antes de encerrar.
- **Documentação:** atualize `USO_backend.md` e `API_ROUTES_RESPONSES.txt` (ambos existem no
  repo e documentam contratos que hoje estão errados — inclusive os nomes de evento do
  WebSocket na seção "Eventos Recebidos do Servidor").
- **Migration:** a tarefa 5 mexe no schema. Gere a migration e confirme que sobe limpa no
  container.

## Validação final (rode e cole a saída)

```bash
TOKEN=$(curl -s -X POST http://localhost:10000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@autouni.edu.br","password":"Admin@123"}' \
  | python3 -c 'import sys,json;print(json.load(sys.stdin)["accessToken"])')
DEV=e497d85a-b9c7-4c7f-9e9c-0aecb6e2a025   # Ar Condicionado A101, começa OFF

# 1. control/toggle deve responder 200 e alternar o status
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"command":"toggle"}' http://localhost:10000/devices/$DEV/control

# 2. lastSeen NÃO pode ter sido tocado por essa escrita via HTTP
docker exec autoUniDb psql -U postgres -d autounidb \
  -c "SELECT status, online, \"lastSeen\" FROM \"Device\" WHERE id='$DEV';"

# 3. o comando precisa ter saído no broker
docker exec autoUniMqtt mosquitto_sub -t 'devices/#' -v -W 3 &
sleep 1
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"command":"off"}' http://localhost:10000/devices/$DEV/control
wait

# 4. bulk-control
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"deviceIds\":[\"$DEV\"],\"command\":\"on\"}" http://localhost:10000/devices/bulk-control

# 5. online agora respeita o booleano
curl -s -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"online":false}' http://localhost:10000/devices/$DEV/online

# 6. update com campo de metadata não pode mais dar 500
curl -s -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"intensity":50}' http://localhost:10000/devices/$DEV -w '\nHTTP %{http_code}\n'

# 7. filtros de query
curl -s -H "Authorization: Bearer $TOKEN" 'http://localhost:10000/devices?status=ON&type=AC' \
  | python3 -c 'import sys,json;d=json.load(sys.stdin);print(len(d),"devices",set(x["status"] for x in d),set(x["type"] for x in d))'
```

Deixe o device `$DEV` no estado original ao terminar (`status=OFF`, `lastSeen=NULL`).

## Ao final, reporte

1. Rotas criadas/alteradas, com o contrato de request/response de cada uma.
2. O que mudou no `schema.prisma` e o nome da migration.
3. Nomes finais dos eventos WebSocket e o payload de cada um — **o frontend precisa
   dessa lista para se ajustar**, então seja literal.
4. Qualquer item acima que você decidiu não fazer, e por quê.
