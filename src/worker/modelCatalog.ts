import type { Env } from './env'

export interface CatalogModel {
  id: string
  name: string
  provider: 'ollama' | 'server' | 'openrouter'
  size?: string
  description?: string
}

const OPENROUTER_FREE_MODELS: CatalogModel[] = [
  { id: 'openrouter:google/gemma-4-31b-it:free', name: 'Gemma 4 31B', provider: 'openrouter', size: '31B', description: 'Google Gemma 4 31B instruction-tuned' },
  { id: 'openrouter:google/gemma-4-26b-a4b-it:free', name: 'Gemma 4 26B', provider: 'openrouter', size: '26B', description: 'Google Gemma 4 26B MoE' },
  { id: 'openrouter:nvidia/nemotron-3.5-lightning:free', name: 'Nemotron 3.5 Lightning', provider: 'openrouter', size: 'Lightning', description: 'NVIDIA Nemotron 3.5 Lightning' },
  { id: 'openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', name: 'Nemotron 3 Nano Omni', provider: 'openrouter', size: '30B', description: 'NVIDIA Nemotron 3 Nano Omni 30B' },
  { id: 'openrouter:nvidia/nemotron-3.5-super-vl:free', name: 'Nemotron 3.5 Super VL', provider: 'openrouter', size: 'Super', description: 'NVIDIA Nemotron 3.5 Super VL' },
  { id: 'openrouter:nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Nemotron 3 Ultra 550B', provider: 'openrouter', size: '550B', description: 'NVIDIA Nemotron 3 Ultra 550B MoE' },
  { id: 'openrouter:z-ai/glm-5.3:free', name: 'GLM 5.3', provider: 'openrouter', size: 'GLM', description: 'Z-AI GLM 5.3' },
  { id: 'openrouter:liquid/lfm-3-1.7b:free', name: 'LFM 3 1.7B', provider: 'openrouter', size: '1.7B', description: 'Liquid Foundation Model 3 1.7B' },
  { id: 'openrouter:prime-intellect/intellect-4:free', name: 'Intellect 4', provider: 'openrouter', size: 'Intellect', description: 'Prime Intellect Intellect 4' },
]

const OLLAMA_MODELS: CatalogModel[] = [
  { id: 'ollama:llama3.2', name: 'Llama 3.2', provider: 'ollama', size: '3B', description: 'Meta Llama 3.2 3B' },
  { id: 'ollama:llama3.1', name: 'Llama 3.1', provider: 'ollama', size: '8B', description: 'Meta Llama 3.1 8B' },
  { id: 'ollama:mistral', name: 'Mistral', provider: 'ollama', size: '7B', description: 'Mistral 7B' },
  { id: 'ollama:mixtral', name: 'Mixtral', provider: 'ollama', size: '8x7B', description: 'Mixtral 8x7B MoE' },
  { id: 'ollama:codellama', name: 'Code Llama', provider: 'ollama', size: '7B', description: 'Code Llama 7B' },
  { id: 'ollama:deepseek-coder', name: 'DeepSeek Coder', provider: 'ollama', size: '6.7B', description: 'DeepSeek Coder 6.7B' },
  { id: 'ollama:qwen2.5', name: 'Qwen 2.5', provider: 'ollama', size: '7B', description: 'Qwen 2.5 7B' },
  { id: 'ollama:phi3', name: 'Phi-3', provider: 'ollama', size: '3.8B', description: 'Microsoft Phi-3 Mini' },
  { id: 'ollama:gemma2', name: 'Gemma 2', provider: 'ollama', size: '9B', description: 'Google Gemma 2 9B' },
  { id: 'ollama:command-r', name: 'Command R', provider: 'ollama', size: '35B', description: 'Cohere Command R' },
  { id: 'ollama:starcoder2', name: 'StarCoder 2', provider: 'ollama', size: '15B', description: 'BigCode StarCoder 2 15B' },
  { id: 'ollama:dolphin-mixtral', name: 'Dolphin Mixtral', provider: 'ollama', size: '8x7B', description: 'Dolphin Mixtral 8x7B' },
  { id: 'ollama:neural-chat', name: 'Neural Chat', provider: 'ollama', size: '7B', description: 'Intel Neural Chat 7B' },
  { id: 'ollama:openchat', name: 'OpenChat', provider: 'ollama', size: '7B', description: 'OpenChat 7B' },
  { id: 'ollama:vicuna', name: 'Vicuna', provider: 'ollama', size: '13B', description: 'Vicuna 13B' },
  { id: 'ollama:orca-mini', name: 'Orca Mini', provider: 'ollama', size: '3B', description: 'Orca Mini 3B' },
  { id: 'ollama:tinyllama', name: 'TinyLlama', provider: 'ollama', size: '1.1B', description: 'TinyLlama 1.1B' },
  { id: 'ollama:deepseek-v3', name: 'DeepSeek V3', provider: 'ollama', size: '671B', description: 'DeepSeek V3 671B MoE' },
  { id: 'ollama:deepseek-r1', name: 'DeepSeek R1', provider: 'ollama', size: '671B', description: 'DeepSeek R1 671B MoE' },
  { id: 'ollama:qwen2.5-coder', name: 'Qwen 2.5 Coder', provider: 'ollama', size: '32B', description: 'Qwen 2.5 Coder 32B' },
  { id: 'ollama:llama3.3', name: 'Llama 3.3', provider: 'ollama', size: '70B', description: 'Meta Llama 3.3 70B' },
  { id: 'ollama:gemma3', name: 'Gemma 3', provider: 'ollama', size: '27B', description: 'Google Gemma 3 27B' },
  { id: 'ollama:phi4', name: 'Phi-4', provider: 'ollama', size: '14B', description: 'Microsoft Phi-4 14B' },
]

export function getAllCatalogModels(): CatalogModel[] {
  return [...OPENROUTER_FREE_MODELS, ...OLLAMA_MODELS]
}
