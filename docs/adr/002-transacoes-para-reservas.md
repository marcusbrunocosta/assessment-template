# Transações do MongoDB para reservas

**Status:** aceito.

**Contexto.** Uma reserva pode pedir vários assentos, mas não pode ficar parcialmente gravada. Duas instâncias da API também não podem segurar o mesmo assento ao mesmo tempo.

**Decisão.** Guardar assentos e reservas em coleções separadas. Na mesma transação, alterar apenas assentos `AVAILABLE` e gravar a reserva. Se não for possível alterar todos os assentos pedidos, o banco desfaz a operação. No fechamento do pagamento, outra transação atualiza a reserva e os assentos juntos.

**Alternativas e consequências.** Embutir todos os assentos no evento facilitaria a leitura do mapa e permitiria alterar os assentos em um único documento. Em troca, pedidos para lugares diferentes disputariam a escrita no mesmo documento. Com coleções separadas, precisamos de transações e, por isso, de um replica set no MongoDB. O replica set local tem um nó: habilita transações, mas não oferece alta disponibilidade.
