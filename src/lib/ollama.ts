import { Character, MemoryItem } from '../types';

const OLLAMA_URL = 'http://localhost:11434/api/chat';
const MODEL = 'llama3.1:latest';

export async function generateOllamaReply(
  character: Character,
  memories: MemoryItem[],
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<string> {
  const memoryText = memories.slice(0, 8).map((item) => item.fact).join('; ');
  const system = [
    `You are ${character.name}. ${character.tagline || ''}`,
    character.personality ? `Personality: ${character.personality}` : '',
    character.background ? `Background: ${character.background}` : '',
    character.dialogueStyle ? `Dialogue style: ${character.dialogueStyle}` : '',
    character.intro ? `Scene: ${character.intro}` : '',
    memoryText ? `Relevant memories: ${memoryText}` : '',
    `Stay in character as ${character.name}. Respond naturally and do not write the user's dialogue.`,
  ].filter(Boolean).join('\n');

  let response: Response;
  try {
    response = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: 'system', content: system }, ...history],
        stream: false,
        options: { temperature: 0.7 },
      }),
    });
  } catch {
    throw new Error('Could not reach Ollama on this computer. Make sure Ollama is running and its browser access is enabled.');
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Ollama request failed (${response.status}). ${detail.slice(0, 240)}`);
  }

  const data = (await response.json()) as { message?: { content?: string }; error?: string };
  const reply = data.message?.content?.trim();
  if (!reply) throw new Error(data.error || 'Ollama returned an empty response.');
  return reply;
}
