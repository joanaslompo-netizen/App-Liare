# Ficha de pedidos — 16/10/2026

Foco aprovado: computador e iPad. Abrir um pedido leva a uma ficha ampla de acompanhamento, sem entrar automaticamente no formulário de edição.

## Acessos e navegação
- Home: entregas, cobranças e encomendas abrem a ficha correspondente, com destaque da seção de origem.
- Lista: número do pedido e Abrir pedido levam à mesma ficha.
- Financeiro: links de pedido levam à ficha com destaque no pagamento.
- Voltar mantém montada a tela anterior, preservando busca e filtros.
- A navegação para outra seção encerra a ficha.

## Organização
- Cabeçalho com cliente, número, data e estados separados de produção, pagamento e entrega.
- Itens à esquerda; pagamento e entrega à direita.
- Receber e Entregar abrem somente os campos da ação, dentro da página. Usam o mesmo serviço financeiro já existente.
- Editar dados e Editar itens são ações separadas. O formulário de itens substitui visualmente a lista, sem repetir os mesmos produtos duas vezes.
- Fatura disponível; histórico, custos, devoluções e cancelamento em acessos secundários.

## Alteração dos itens
- Quantidades, preços, inclusão, remoção e troca de produto mantêm o ID e número do pedido.
- Composição e referências de personalizados existentes são preservadas. Um novo personalizado pode entrar com composição/custo ainda a definir.
- Totais, descontos, frete e reserva usam a operação save_order existente. A edição não cria recebimento nem entrega.
- Aumento do total gera saldo adicional; redução abaixo do pago preserva excedente em crédito do cliente identificado, com aviso antes de salvar.
- Produto/preço de item com histórico de entrega e remoção desse item ficam protegidos. Quantidade não pode ficar abaixo da entrega líquida.

## Validação
- npm run lint; npm run build.
- npm run test:group1 e npm run test:finance.
- npm run test:orders: abertura sem pop-up, quantidade/preço, substituição e inclusão no mesmo pedido, recebimento original preservado, crédito excedente, reserva sem baixa física, entrega parcial, proteção de item entregue, busca e dados preservados ao voltar/reabrir. Dados sintéticos em armazenamento isolado.
- Conferência visual da versão publicada usa a sessão de exemplos da nuvem. A conta real e a sincronização entre aparelhos não fazem parte dessa comprovação.

## Criação de novo pedido — 16/10/2026
- Página ampla, com paleta creme/terracota e três etapas: cliente e entrega; produtos; conferir e salvar. Resumo lateral com produtos, desconto, frete e total; custos em área recolhível.
- As etapas permanecem montadas. Voltar e avançar preserva cliente avulso/cadastrado, cadastro rápido, data, canal, modalidade, entrega, produtos, quantidade/preço, personalizado/composição/seleções variáveis, cupom/desconto manual, frete, categoria de pagamento, entrada, prazo, notas e rascunho.
- Trocar entre catálogo e personalizado preserva a composição em preenchimento. Concluir bloqueia itens e insumos ainda não adicionados, em vez de descartá-los silenciosamente. Limpar item exige confirmação e não remove itens já adicionados.
- O salvamento segue a mesma operação financeira. Sem alteração do formato de dados ou da lógica de reserva, recebimento e entrega.
- test-new-order.tsx verifica criação completa com catálogo + personalizado/composição, navegação de ida/volta, cupom, frete, pagamento parcial, prazos e observações no objeto final. Usa dados sintéticos e não grava na conta real.

## Kit presente com dois aromas escolhidos no pedido

- Em **Receitas**, cadastre uma nova peça com **Kit com aromas escolhidos no pedido**. Informe o nome, escolha o modelo da latinha de 45 g e do difusor para carro e defina o preço. O kit rende 1 e não tem estoque próprio. Uma receita existente sem saldo, histórico ou vínculos pode ser convertida no mesmo formulário, sem duplicar o cadastro. Se necessário, adicione, na receita, somente materiais fixos de embalagem.
- Em **Novo pedido**, selecione o kit e escolha cada aroma. A seleção exige os dois campos. Cada combinação é uma linha comercial com preço próprio; seus aromas aparecem na ficha e nas faturas. Use **Trocar aromas** antes de entregar.
- O pedido confirmado reserva as variações reais dos componentes. Kits incompletos informam a peça pendente; produzir o componente e atualizar a reserva não muda a escolha. A entrega baixa as peças e a embalagem uma vez. Devolução com reposição repõe apenas as peças.
- As opções vêm dos modelos cadastrados. Para aroma não cadastrado, crie a variação na família correta antes de incluí-la no pedido. O recurso não cria receitas ou pedidos na base automaticamente.

## Promoção por item na fatura

- No pedido, o preço unitário continua sendo o valor efetivamente cobrado. Ao colocar um preço menor que o do catálogo, o app sugere o valor de tabela como **Preço original na fatura**. É possível preencher, ajustar ou deixar esse campo em branco em cada linha.
- O preço original fica salvo no pedido e não muda se o catálogo for atualizado. A fatura mostra **De** (valor original riscado) e **Por** (valor unitário promocional em destaque); o subtotal multiplica somente o valor cobrado pela quantidade. Na fatura do WhatsApp a mesma comparação aparece em texto.
- Descontos gerais, cupons e frete continuam separados. O preço original é informativo e não é aplicado como outro desconto.
