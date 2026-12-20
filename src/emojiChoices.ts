/** Emojis offered by Set Emoji, so one can be picked without looking it up. Keywords (English and Portuguese) make them searchable. */
export interface EmojiChoice { emoji: string; keywords: string }
export interface EmojiSection { title: string; items: EmojiChoice[] }

const e = (emoji: string, keywords: string): EmojiChoice => ({ emoji, keywords });

export const EMOJI_SECTIONS: EmojiSection[] = [
  { title: "Status", items: [
    e("🔥", "urgent fire hot · urgente fogo"),
    e("⭐", "star favorite important · estrela favorito importante"),
    e("✅", "done ok check · feito concluído"),
    e("⏳", "waiting pending · esperando pendente"),
    e("🚧", "wip in progress construction · em andamento obra"),
    e("❗", "attention alert · atenção alerta"),
    e("❓", "question doubt · pergunta dúvida"),
    e("🐛", "bug error · erro"),
    e("💤", "paused idle sleep · pausado parado"),
    e("🧊", "frozen on hold · congelado em espera"),
    e("🔒", "locked private · bloqueado privado"),
    e("🎯", "goal target focus · meta alvo foco"),
  ] },
  { title: "Work", items: [
    e("💻", "code computer dev · código computador"),
    e("🛠️", "tools fix build · ferramentas conserto"),
    e("🔧", "settings config wrench · configuração ajuste"),
    e("🧪", "test experiment · teste experimento"),
    e("🚀", "launch release deploy · lançamento publicar"),
    e("📦", "package delivery · pacote entrega"),
    e("🔍", "search research review · busca pesquisa revisão"),
    e("📊", "data chart report · dados gráfico relatório"),
    e("📈", "growth metrics · crescimento métricas"),
    e("🗂️", "organize files · organizar arquivos"),
    e("🧹", "cleanup · limpeza"),
    e("🤖", "ai bot automation · ia robô automação"),
  ] },
  { title: "Writing and media", items: [
    e("📝", "write note draft · escrever nota rascunho"),
    e("✏️", "edit pencil · editar lápis"),
    e("📄", "document page · documento página"),
    e("📰", "news newspaper · notícia jornal"),
    e("📣", "announce campaign · anúncio campanha"),
    e("✉️", "email letter · e-mail carta ofício"),
    e("💬", "chat message social · conversa mensagem"),
    e("📸", "photo instagram · foto"),
    e("🎬", "video film · vídeo filme"),
    e("🎨", "design art · arte"),
    e("🌐", "web site internet · site"),
    e("📅", "calendar date schedule · calendário data agenda"),
  ] },
  { title: "Topics", items: [
    e("❤️", "heart care · coração cuidado"),
    e("🏥", "health hospital · saúde"),
    e("🩹", "first aid bandage · primeiros socorros curativo"),
    e("🤝", "partnership volunteer · parceria voluntário"),
    e("🎓", "school course education · escola curso educação"),
    e("📚", "study books reading · estudo livros leitura"),
    e("💰", "money budget finance · dinheiro orçamento"),
    e("⚖️", "legal law · jurídico lei"),
    e("🏛️", "institution government · instituição governo"),
    e("🏠", "home personal · casa pessoal"),
    e("🌍", "world international · mundo internacional"),
    e("💡", "idea · ideia"),
  ] },
  { title: "Colors and shapes", items: [
    e("🔴", "red · vermelho"), e("🟠", "orange · laranja"), e("🟡", "yellow · amarelo"),
    e("🟢", "green · verde"), e("🔵", "blue · azul"), e("🟣", "purple · roxo"),
    e("⚫", "black · preto"), e("⚪", "white · branco"), e("🔶", "diamond · losango"),
  ] },
];

/** Emojis already in use, most used first, without repeats. */
export function emojisInUse(values: Iterable<string>): string[] {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}
