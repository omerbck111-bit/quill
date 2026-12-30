// Seed catalog for the "model repository": a broad list of large open models
// that can be served locally (Ollama / llama.cpp) or through free hosted
// providers (OpenRouter). Stored in the `ai_models` D1 table. The user can
// add more by inserting rows or by pulling models on their server.

export type CatalogModel = {
  id: string
  name: string
  provider: 'ollama' | 'openrouter' | 'server'
  model: string
  size?: string
  description: string
  free: boolean
}

export const CATALOG_SEED: CatalogModel[] = [
  { id: 'ollama:llama3.2:1b', name: 'Llama 3.2 1B', provider: 'ollama', model: 'llama3.2:1b', size: '1.3 GB', description: 'Tiny, fastest', free: true },
  { id: 'ollama:llama3.2', name: 'Llama 3.2 3B', provider: 'ollama', model: 'llama3.2', size: '2.0 GB', description: 'Small and quick', free: true },
  { id: 'ollama:llama3.1', name: 'Llama 3.1 8B', provider: 'ollama', model: 'llama3.1', size: '4.7 GB', description: 'Solid general model', free: true },
  { id: 'ollama:llama3.1:70b', name: 'Llama 3.1 70B', provider: 'ollama', model: 'llama3.1:70b', size: '40 GB', description: 'Large, high quality', free: true },
  { id: 'ollama:llama3.3', name: 'Llama 3.3 70B', provider: 'ollama', model: 'llama3.3', size: '43 GB', description: 'Latest Llama 70B', free: true },
  { id: 'ollama:qwen2.5', name: 'Qwen 2.5 7B', provider: 'ollama', model: 'qwen2.5', size: '4.7 GB', description: 'Strong multilingual', free: true },
  { id: 'ollama:qwen2.5:14b', name: 'Qwen 2.5 14B', provider: 'ollama', model: 'qwen2.5:14b', size: '9 GB', description: 'Better reasoning', free: true },
  { id: 'ollama:qwen2.5:32b', name: 'Qwen 2.5 32B', provider: 'ollama', model: 'qwen2.5:32b', size: '20 GB', description: 'Large Qwen', free: true },
  { id: 'ollama:qwen2.5:72b', name: 'Qwen 2.5 72B', provider: 'ollama', model: 'qwen2.5:72b', size: '47 GB', description: 'Top open Qwen', free: true },
  { id: 'ollama:qwen2.5-coder', name: 'Qwen 2.5 Coder 7B', provider: 'ollama', model: 'qwen2.5-coder', size: '4.7 GB', description: 'Code-focused', free: true },
  { id: 'ollama:deepseek-r1', name: 'DeepSeek R1 7B', provider: 'ollama', model: 'deepseek-r1', size: '4.7 GB', description: 'Reasoning model', free: true },
  { id: 'ollama:deepseek-r1:14b', name: 'DeepSeek R1 14B', provider: 'ollama', model: 'deepseek-r1:14b', size: '9 GB', description: 'Reasoning, larger', free: true },
  { id: 'ollama:deepseek-r1:32b', name: 'DeepSeek R1 32B', provider: 'ollama', model: 'deepseek-r1:32b', size: '20 GB', description: 'Strong reasoning', free: true },
  { id: 'ollama:deepseek-r1:70b', name: 'DeepSeek R1 70B', provider: 'ollama', model: 'deepseek-r1:70b', size: '43 GB', description: 'Top reasoning', free: true },
  { id: 'ollama:mistral', name: 'Mistral 7B', provider: 'ollama', model: 'mistral', size: '4.1 GB', description: 'Fast European model', free: true },
  { id: 'ollama:mixtral', name: 'Mixtral 8x7B', provider: 'ollama', model: 'mixtral', size: '26 GB', description: 'Mixture of experts', free: true },
  { id: 'ollama:gemma2', name: 'Gemma 2 9B', provider: 'ollama', model: 'gemma2', size: '5.4 GB', description: 'Google open model', free: true },
  { id: 'ollama:gemma2:27b', name: 'Gemma 2 27B', provider: 'ollama', model: 'gemma2:27b', size: '16 GB', description: 'Larger Gemma', free: true },
  { id: 'ollama:phi3', name: 'Phi-3 Mini', provider: 'ollama', model: 'phi3', size: '2.3 GB', description: 'Microsoft small model', free: true },
  { id: 'ollama:phi3:medium', name: 'Phi-3 Medium', provider: 'ollama', model: 'phi3:medium', size: '7.9 GB', description: 'Microsoft medium', free: true },
  { id: 'ollama:codellama', name: 'Code Llama 7B', provider: 'ollama', model: 'codellama', size: '3.8 GB', description: 'Code completion', free: true },
  { id: 'ollama:starcoder2:7b', name: 'StarCoder2 7B', provider: 'ollama', model: 'starcoder2:7b', size: '4.0 GB', description: 'Code model', free: true },
  { id: 'openrouter:google/gemma-4-31b-it:free', name: 'Gemma 4 31B (free)', provider: 'openrouter', model: 'google/gemma-4-31b-it:free', size: 'hosted', description: 'Free hosted, large', free: true },
  { id: 'openrouter:google/gemma-4-26b-a4b-it:free', name: 'Gemma 4 26B (free)', provider: 'openrouter', model: 'google/gemma-4-26b-a4b-it:free', size: 'hosted', description: 'Free hosted MoE', free: true },
  { id: 'openrouter:nvidia/nemotron-3.5-lightning:free', name: 'Nemotron 3.5 Lightning (free)', provider: 'openrouter', model: 'nvidia/nemotron-3.5-lightning:free', size: 'hosted', description: 'Free hosted, fast', free: true },
  { id: 'openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', name: 'Nemotron 3 Nano Omni 30B (free)', provider: 'openrouter', model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', size: 'hosted', description: 'Free hosted reasoning', free: true },
  { id: 'openrouter:nvidia/nemotron-3.5-super-vl:free', name: 'Nemotron 3.5 Super VL (free)', provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free', size: 'hosted', description: 'Free hosted multimodal', free: true },
  { id: 'openrouter:nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Nemotron 3 Ultra 550B (free)', provider: 'openrouter', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', size: 'hosted', description: 'Free hosted very large', free: true },
  { id: 'openrouter:z-ai/glm-5.3:free', name: 'GLM 5.3 (free)', provider: 'openrouter', model: 'z-ai/glm-5.3:free', size: 'hosted', description: 'Free hosted GLM', free: true },
  { id: 'openrouter:liquid/lfm-3-1.7b:free', name: 'LFM 3 1.7B (free)', provider: 'openrouter', model: 'liquid/lfm-3-1.7b:free', size: 'hosted', description: 'Free hosted small', free: true },
  { id: 'openrouter:prime-intellect/intellect-4:free', name: 'Intellect 4 (free)', provider: 'openrouter', model: 'prime-intellect/intellect-4:free', size: 'hosted', description: 'Free hosted', free: true },
  { id: 'server:omer-local', name: 'Omer Local (Qwen 2.5 3B)', provider: 'server', model: 'omer-local', size: '1.9 GB', description: 'Hosted llama.cpp model', free: true },
]

export const PROVIDERS = [
  { id: 'ollama', name: 'Ollama (self-hosted)', free: true },
  { id: 'openrouter', name: 'OpenRouter (free hosted)', free: true },
  { id: 'server', name: 'Hosted local server', free: true },
] as const
