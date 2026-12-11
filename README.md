# Reserva de assentos

API de reserva de ingressos que protege os assentos mesmo quando várias instâncias recebem pedidos ao mesmo tempo. O pagamento é simulado e roda em um worker separado. O [enunciado](./DESAFIO.md) e o [contrato OpenAPI](./openapi.yaml) foram mantidos como referência.

## Subir a stack

Requisitos: Docker com Compose v2. A execução pelo Docker não exige Node.js instalado na máquina.

```bash
docker compose up -d --build --scale api=3 --scale worker=2 --wait
```

- **API:** `http://localhost:8080`. O HAProxy distribui requisições entre as réplicas que passam no check de prontidão.
- **Grafana:** [dashboard Reserva de assentos](http://localhost:3000/d/seat-reservations/reserva-de-assentos), disponível sem login no ambiente local. Se quiser entrar como administrador, use `admin` / `admin`. O dashboard e as fontes de dados são provisionados por arquivo.
- **Saúde:** `GET /health/live` verifica se o processo responde; `GET /health/ready` também verifica MongoDB e RabbitMQ.

Para acompanhar a execução ou parar a stack, preservando os volumes:

```bash
docker compose ps
docker compose logs -f api worker
docker compose down
```

### Configuração do pagamento

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `PAYMENT_MIN_LATENCY_MS` | `200` | Espera mínima em milissegundos. |
| `PAYMENT_MAX_LATENCY_MS` | `1500` | Espera máxima em milissegundos. |
| `PAYMENT_DECLINE_RATE` | `0.2` | Probabilidade de recusa entre 0 e 1. |

Por exemplo, para forçar a recusa nas novas reservas, suba a stack com:

```bash
PAYMENT_DECLINE_RATE=1 docker compose up -d --scale api=3 --scale worker=2 --wait
```

Use `0` para forçar aprovação. Para voltar ao comportamento normal, repita o comando de subida sem a variável.

## Experimentar a API

Crie um evento. A resposta inclui seu ID e o header `ETag: "1"`.

```bash
curl -i http://localhost:8080/events \
  -H 'Content-Type: application/json' \
  -d '{"name":"Show de abertura","startsAt":"2027-03-10T20:00:00Z","rows":2,"seatsPerRow":3}'
```

Substitua `EVENT_ID` pelo ID que a API retornou e faça uma reserva:

```bash
curl -i http://localhost:8080/events/EVENT_ID/reservations \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: exemplo-001' \
  -d '{"seatIds":["A1","A2"]}'
```

O primeiro pedido bem-sucedido retorna `201`, com a reserva `PENDING`. Repita o pedido com a mesma chave e o mesmo corpo para receber a mesma reserva. Para uma nova intenção de compra, gere outra chave. Consulte `GET /reservations/RESERVATION_ID` para ver o resultado e `GET /events/EVENT_ID/seats` para conferir os assentos. Para editar um evento, leia o `ETag` atual e envie esse valor em `If-Match` no `PATCH /events/EVENT_ID`.

## Testes e CI

Com Node.js 24 e Docker, suba somente as dependências e rode a suíte inteira:

```bash
docker compose up -d --wait mongo rabbitmq
npm ci --ignore-scripts
npm test
```

Os testes de integração usam MongoDB e RabbitMQ reais, com banco e fila isolados por execução da suíte. Um teste reproduz o estado deixado por um worker interrompido antes de publicar e verifica que outro worker confirma a reserva sem repetir o `POST`. O script `npm run test:unit` roda só os unitários.

A cada push, o [CI](./.github/workflows/ci.yaml) constrói a imagem, sobe a stack completa com três APIs e dois workers e roda `npm test` e os cenários do k6, incluindo a queda de um worker. Se um teste falhar, o workflow mostra os logs antes de remover a stack e os volumes temporários do runner. O cenário `load` registra o comportamento sob carga, mas não impõe uma meta de latência.

Com a stack completa de pé, os cenários fornecidos pelo desafio podem ser executados assim no Linux:

```bash
for scenario in double-booking lost-update idempotency load; do
  docker run --rm --network host -v "$PWD/k6:/scripts:ro" grafana/k6:2.4.0 \
    run "/scripts/$scenario.js" || break
done
bash scripts/chaos.sh
```

No Docker Desktop, troque `--network host` por `-e BASE_URL=http://host.docker.internal:8080` para o k6. O script de caos derruba e religa um worker; o cenário `load` é observacional e serve para acompanhar o painel.

## Como ler o Grafana

O dashboard mostra **requisições por segundo**, **latência p95** e **erros HTTP por rota**, além dos conflitos por código, das reservas criadas, confirmadas e canceladas, e do p95 entre criação e confirmação. P95 é o tempo abaixo do qual ficaram aproximadamente 95% das observações. Os contadores exibidos são dos processos em execução e reiniciam com eles.

Depois de gerar algumas requisições, aguarde os ciclos de exportação. As métricas são exportadas a cada 5 segundos; os painéis de taxa precisam de ao menos duas amostras. Abra um log HTTP para ver o `trace_id` e seguir para o Tempo ou busque o ID em **Explore → Tempo**. Ao abrir o trace de um POST que criou uma reserva, procure o trecho `process payment` do serviço `reservation-worker`. A mensagem do RabbitMQ leva o contexto do trace nos cabeçalhos, então o worker continua o mesmo trace mesmo depois de a API responder. O log `payment_settled` usa o mesmo `trace_id`. Mensagens antigas sem esses cabeçalhos continuam válidas e o worker inicia outro trace para elas.

Em **Alerting → Alert rules**, a [regra de erros 5xx](./infra/grafana/alert-rules.yaml) acompanha a média dos últimos 5 minutos. Ela entra em alerta se passar de 6 respostas `5xx` por minuto e ficar acima desse limite por 5 minutos seguidos. A regra exclui os health checks e monitora apenas respostas geradas pela API, não erros produzidos pelo balanceador. O estado aparece no Grafana; não há envio de notificações externas configurado.

## Decisões e trade-offs

- **NestJS e MongoDB:** módulos de eventos, reservas e pagamento. Eventos, assentos e reservas são documentos separados. Assentos embutidos simplificariam a leitura do evento, mas cada alteração concorreria pelo mesmo documento. Com assentos separados, a transação mantém a reserva e os lugares consistentes; o replica set local de um nó habilita transações, não alta disponibilidade.
- **Concorrência e idempotência:** a versão faz parte do filtro do `PATCH`, e a escrita dos assentos exige `AVAILABLE`. A `Idempotency-Key` é única no banco; mesmo evento e mesma lista na mesma ordem identificam o reenvio. Réplicas não precisam compartilhar locks em memória.
- **RabbitMQ:** usamos uma fila durável de tarefas com confirmação de publicação e `ack` manual do worker. Redis Streams também serviria, mas exigiria recuperar pendências de consumidores; Kafka seria mais interessante se precisássemos manter um histórico para replay. O worker só confirma a mensagem depois de salvar o resultado. Reentrega não duplica a mudança de estado porque só uma atualização de `PENDING` pode vencer.
- **Outbox transacional:** a própria reserva guarda a intenção de publicar e os cabeçalhos do trace, na mesma transação que segura os assentos. A API responde `201` após gravar no MongoDB. Em segundo plano, os workers buscam intenções pendentes no banco e só as marcam como enviadas após confirmação do RabbitMQ. Cada tentativa tem um prazo para que outra réplica possa retomá-la se o processo cair. Um reenvio HTTP não cria outra intenção de publicação.
- **OpenTelemetry e Grafana LGTM:** a API e o worker exportam por OTLP. A imagem integrada reúne o coletor, Prometheus, Loki e Tempo, reduzindo a configuração local em relação a manter serviços separados. Registramos o molde da rota, e não URLs com IDs, para limitar o número de séries. Essa imagem integrada é conveniente para a prova, não uma topologia de produção.

Os ADRs (registros de decisão de arquitetura) detalham a [escolha do RabbitMQ](./docs/adr/001-rabbitmq-para-pagamentos.md) e o [uso de transações para reservas](./docs/adr/002-transacoes-para-reservas.md).

## Limitações e próximos passos

O gateway é simulado e a stack tem uma única instância de MongoDB e de RabbitMQ. Durante uma indisponibilidade, reservas podem permanecer `PENDING` até a recuperação dos serviços. Não existe uma transação única entre banco e fila: se a publicação for confirmada e o processo cair antes de registrá-la no MongoDB, a outbox pode publicar de novo. O worker protege a finalização no banco; com um gateway real, seria necessário também usar uma chave de idempotência na cobrança.

## Uso de IA

Usei o Codex para discutir alternativas, implementar por etapas, explicar o fluxo do código e auxiliar na execução e no diagnóstico dos testes. O enunciado, o contrato OpenAPI e os cenários fornecidos foram mantidos como referência.
