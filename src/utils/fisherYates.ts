export function gerarUnicosFisherYates(quantidade: number, min: number, max: number) {
  const totalDisponivel = max - min + 1;
  if (quantidade > totalDisponivel) {
    throw new Error("Quantidade maior que o intervalo disponível.");
  }

  const pool = [];
  for (let i = min; i <= max; i++) {
    pool.push(i);
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return pool.slice(0, quantidade);
}