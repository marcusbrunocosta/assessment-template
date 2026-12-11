# RabbitMQ para pagamentos assíncronos

**Status:** aceito.

**Contexto.** A API deve aceitar a reserva sem esperar a simulação do pagamento. Vários workers podem consumir as tarefas, e a queda de um deles não pode fazer uma mensagem já entregue desaparecer.

**Decisão.** Usar uma fila durável do RabbitMQ. A API registra a intenção de publicar junto com a reserva no MongoDB e responde sem esperar a fila. Uma rotina no worker publica as intenções pendentes e só as marca como enviadas após confirmação do RabbitMQ. No consumo, o worker confirma a mensagem com um `ack` só depois de salvar o resultado. Se cair antes do `ack`, a fila pode reentregar a tarefa. O MongoDB impede que a reentrega altere uma reserva que já saiu de `PENDING`.

**Alternativas e consequências.** Redis Streams também suporta reentrega, mas precisaríamos recuperar as mensagens deixadas por consumidores que caíram. Kafka seria útil se precisássemos manter um histórico para reprocessar eventos. O RabbitMQ não resolve sozinho a janela entre gravar no MongoDB e publicar; por isso, a intenção é persistida como uma outbox no documento da própria reserva. Se a publicação ocorrer e o worker cair antes de marcar o envio, a outbox pode publicar novamente. Essa duplicação é aceita e o consumidor é idempotente na finalização da reserva.
