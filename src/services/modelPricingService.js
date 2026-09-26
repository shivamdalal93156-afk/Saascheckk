import { query } from '../config/db.js';

/**
 * Unified Model Pricing Service
 * Single source of truth for token, cache, and dynamic time-of-day rates across SaaSCheck.
 */

// In-memory cache of model pricing rows
let pricingCache = new Map();
let isInitialized = false;

// Fallback hardcoded rates to guarantee synchronous non-null safety at boot
export const FALLBACK_PRICING = [
  // =========================================================================
  // OpenAI Models (Verified live from developers.openai.com/api/docs/pricing)
  // =========================================================================
  // 1. Split-Tier Models (>272K input token threshold triggers long-context pricing)
  {
    model: 'gpt-6-astra',
    provider: 'openai',
    input_rate_per_1m: 10.0,
    output_rate_per_1m: 50.0,
    cache_read_rate_per_1m: 1.0,
    cache_create_rate_per_1m: 12.5,
    cache_create_5m_rate_per_1m: 12.5,
    cache_create_1h_rate_per_1m: 12.5,
    input_rate_long_per_1m: 20.0,
    output_rate_long_per_1m: 75.0,
    cache_read_rate_long_per_1m: 2.0,
    cache_create_rate_long_per_1m: 25.0,
    cache_create_5m_rate_long_per_1m: 25.0,
    cache_create_1h_rate_long_per_1m: 25.0,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-6-sol',
    provider: 'openai',
    input_rate_per_1m: 2.0,
    output_rate_per_1m: 10.0,
    cache_read_rate_per_1m: 0.20,
    cache_create_rate_per_1m: 2.5,
    cache_create_5m_rate_per_1m: 2.5,
    cache_create_1h_rate_per_1m: 2.5,
    input_rate_long_per_1m: 4.0,
    output_rate_long_per_1m: 15.0,
    cache_read_rate_long_per_1m: 0.40,
    cache_create_rate_long_per_1m: 5.0,
    cache_create_5m_rate_long_per_1m: 5.0,
    cache_create_1h_rate_long_per_1m: 5.0,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-6-luna',
    provider: 'openai',
    input_rate_per_1m: 0.10,
    output_rate_per_1m: 0.50,
    cache_read_rate_per_1m: 0.01,
    cache_create_rate_per_1m: 0.125,
    cache_create_5m_rate_per_1m: 0.125,
    cache_create_1h_rate_per_1m: 0.125,
    input_rate_long_per_1m: 0.20,
    output_rate_long_per_1m: 0.75,
    cache_read_rate_long_per_1m: 0.02,
    cache_create_rate_long_per_1m: 0.25,
    cache_create_5m_rate_long_per_1m: 0.25,
    cache_create_1h_rate_long_per_1m: 0.25,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-5.6-sol',
    provider: 'openai',
    input_rate_per_1m: 4.0, // Corrected from $5.00
    output_rate_per_1m: 20.0, // Corrected from $30.00
    cache_read_rate_per_1m: 0.40, // Corrected from $2.50
    cache_create_rate_per_1m: 5.0,
    cache_create_5m_rate_per_1m: 5.0,
    cache_create_1h_rate_per_1m: 5.0,
    input_rate_long_per_1m: 8.0,
    output_rate_long_per_1m: 30.0,
    cache_read_rate_long_per_1m: 0.80,
    cache_create_rate_long_per_1m: 10.0,
    cache_create_5m_rate_long_per_1m: 10.0,
    cache_create_1h_rate_long_per_1m: 10.0,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-5.6-terra',
    provider: 'openai',
    input_rate_per_1m: 2.0,
    output_rate_per_1m: 12.0,
    cache_read_rate_per_1m: 0.20,
    cache_create_rate_per_1m: 2.5,
    cache_create_5m_rate_per_1m: 2.5,
    cache_create_1h_rate_per_1m: 2.5,
    input_rate_long_per_1m: 4.0,
    output_rate_long_per_1m: 18.0,
    cache_read_rate_long_per_1m: 0.40,
    cache_create_rate_long_per_1m: 5.0,
    cache_create_5m_rate_long_per_1m: 5.0,
    cache_create_1h_rate_long_per_1m: 5.0,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-5.6-luna',
    provider: 'openai',
    input_rate_per_1m: 0.20,
    output_rate_per_1m: 1.20,
    cache_read_rate_per_1m: 0.02,
    cache_create_rate_per_1m: 0.25,
    cache_create_5m_rate_per_1m: 0.25,
    cache_create_1h_rate_per_1m: 0.25,
    input_rate_long_per_1m: 0.40,
    output_rate_long_per_1m: 1.80,
    cache_read_rate_long_per_1m: 0.04,
    cache_create_rate_per_1m: 0.50,
    cache_create_5m_rate_per_1m: 0.50,
    cache_create_1h_rate_per_1m: 0.50,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-5.5',
    provider: 'openai',
    input_rate_per_1m: 5.0,
    output_rate_per_1m: 30.0,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 5.0,
    cache_create_5m_rate_per_1m: 5.0,
    cache_create_1h_rate_per_1m: 5.0,
    input_rate_long_per_1m: 10.0,
    output_rate_long_per_1m: 45.0,
    cache_read_rate_long_per_1m: 1.0,
    cache_create_rate_long_per_1m: 10.0,
    cache_create_5m_rate_long_per_1m: 10.0,
    cache_create_1h_rate_per_1m: 10.0,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-5.5-pro',
    provider: 'openai',
    input_rate_per_1m: 30.0,
    output_rate_per_1m: 180.0,
    cache_read_rate_per_1m: 30.0,
    cache_create_rate_per_1m: 30.0,
    cache_create_5m_rate_per_1m: 30.0,
    cache_create_1h_rate_per_1m: 30.0,
    input_rate_long_per_1m: 60.0,
    output_rate_long_per_1m: 270.0,
    cache_read_rate_long_per_1m: 60.0,
    cache_create_rate_long_per_1m: 60.0,
    cache_create_5m_rate_long_per_1m: 60.0,
    cache_create_1h_rate_long_per_1m: 60.0,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-5.4',
    provider: 'openai',
    input_rate_per_1m: 2.50,
    output_rate_per_1m: 15.0,
    cache_read_rate_per_1m: 0.25,
    cache_create_rate_per_1m: 2.50,
    cache_create_5m_rate_per_1m: 2.50,
    cache_create_1h_rate_per_1m: 2.50,
    input_rate_long_per_1m: 5.0,
    output_rate_long_per_1m: 22.50,
    cache_read_rate_long_per_1m: 0.50,
    cache_create_rate_per_1m: 5.0,
    cache_create_5m_rate_per_1m: 5.0,
    cache_create_1h_rate_per_1m: 5.0,
    long_context_threshold_tokens: 272000
  },
  {
    model: 'gpt-5.4-pro',
    provider: 'openai',
    input_rate_per_1m: 30.0,
    output_rate_per_1m: 180.0,
    cache_read_rate_per_1m: 30.0,
    cache_create_rate_per_1m: 30.0,
    cache_create_5m_rate_per_1m: 30.0,
    cache_create_1h_rate_per_1m: 30.0,
    input_rate_long_per_1m: 60.0,
    output_rate_long_per_1m: 270.0,
    cache_read_rate_long_per_1m: 60.0,
    cache_create_rate_long_per_1m: 60.0,
    cache_create_5m_rate_long_per_1m: 60.0,
    cache_create_1h_rate_per_1m: 60.0,
    long_context_threshold_tokens: 272000
  },

  // 2. Single-Tier OpenAI Models
  { model: 'gpt-5.4-mini', provider: 'openai', input_rate_per_1m: 0.75, output_rate_per_1m: 4.50, cache_read_rate_per_1m: 0.075, cache_create_rate_per_1m: 0.75, cache_create_5m_rate_per_1m: 0.75, cache_create_1h_rate_per_1m: 0.75 },
  { model: 'gpt-5.4-nano', provider: 'openai', input_rate_per_1m: 0.20, output_rate_per_1m: 1.25, cache_read_rate_per_1m: 0.02, cache_create_rate_per_1m: 0.20, cache_create_5m_rate_per_1m: 0.20, cache_create_1h_rate_per_1m: 0.20 },
  { model: 'gpt-5.2', provider: 'openai', input_rate_per_1m: 1.75, output_rate_per_1m: 14.00, cache_read_rate_per_1m: 0.175, cache_create_rate_per_1m: 1.75, cache_create_5m_rate_per_1m: 1.75, cache_create_1h_rate_per_1m: 1.75 },
  { model: 'gpt-5.2-pro', provider: 'openai', input_rate_per_1m: 21.0, output_rate_per_1m: 168.0, cache_read_rate_per_1m: 21.0, cache_create_rate_per_1m: 21.0, cache_create_5m_rate_per_1m: 21.0, cache_create_1h_rate_per_1m: 21.0 },
  { model: 'gpt-5.1', provider: 'openai', input_rate_per_1m: 1.25, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 0.125, cache_create_rate_per_1m: 1.25, cache_create_5m_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gpt-5', provider: 'openai', input_rate_per_1m: 1.25, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 0.125, cache_create_rate_per_1m: 1.25, cache_create_5m_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gpt-5-mini', provider: 'openai', input_rate_per_1m: 0.25, output_rate_per_1m: 2.0, cache_read_rate_per_1m: 0.025, cache_create_rate_per_1m: 0.25, cache_create_5m_rate_per_1m: 0.25, cache_create_1h_rate_per_1m: 0.25 },
  { model: 'gpt-5-nano', provider: 'openai', input_rate_per_1m: 0.05, output_rate_per_1m: 0.40, cache_read_rate_per_1m: 0.005, cache_create_rate_per_1m: 0.05, cache_create_5m_rate_per_1m: 0.05, cache_create_1h_rate_per_1m: 0.05 },
  { model: 'gpt-5-pro', provider: 'openai', input_rate_per_1m: 15.0, output_rate_per_1m: 120.0, cache_read_rate_per_1m: 15.0, cache_create_rate_per_1m: 15.0, cache_create_5m_rate_per_1m: 15.0, cache_create_1h_rate_per_1m: 15.0 },
  { model: 'gpt-4.1', provider: 'openai', input_rate_per_1m: 2.0, output_rate_per_1m: 8.0, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 2.0, cache_create_5m_rate_per_1m: 2.0, cache_create_1h_rate_per_1m: 2.0 },
  { model: 'gpt-4.1-mini', provider: 'openai', input_rate_per_1m: 0.40, output_rate_per_1m: 1.60, cache_read_rate_per_1m: 0.10, cache_create_rate_per_1m: 0.40, cache_create_5m_rate_per_1m: 0.40, cache_create_1h_rate_per_1m: 0.40 },
  { model: 'gpt-4.1-nano', provider: 'openai', input_rate_per_1m: 0.10, output_rate_per_1m: 0.40, cache_read_rate_per_1m: 0.025, cache_create_rate_per_1m: 0.10, cache_create_5m_rate_per_1m: 0.10, cache_create_1h_rate_per_1m: 0.10 },
  { model: 'gpt-4o', provider: 'openai', input_rate_per_1m: 2.5, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 1.25, cache_create_rate_per_1m: 2.5, cache_create_1h_rate_per_1m: 2.5 },
  { model: 'gpt-4o-2024-05-13', provider: 'openai', input_rate_per_1m: 5.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 5.0, cache_create_rate_per_1m: 5.0, cache_create_1h_rate_per_1m: 5.0 },
  { model: 'gpt-4o-mini', provider: 'openai', input_rate_per_1m: 0.15, output_rate_per_1m: 0.6, cache_read_rate_per_1m: 0.075, cache_create_rate_per_1m: 0.15, cache_create_1h_rate_per_1m: 0.15 },
  { model: 'o1', provider: 'openai', input_rate_per_1m: 15.0, output_rate_per_1m: 60.0, cache_read_rate_per_1m: 7.5, cache_create_rate_per_1m: 15.0, cache_create_1h_rate_per_1m: 15.0 },
  { model: 'o1-pro', provider: 'openai', input_rate_per_1m: 150.0, output_rate_per_1m: 600.0, cache_read_rate_per_1m: 150.0, cache_create_rate_per_1m: 150.0, cache_create_1h_rate_per_1m: 150.0 },
  { model: 'o3', provider: 'openai', input_rate_per_1m: 2.0, output_rate_per_1m: 8.0, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 2.0, cache_create_1h_rate_per_1m: 2.0 }, // Corrected cache_read from $1.00
  { model: 'o3-pro', provider: 'openai', input_rate_per_1m: 20.0, output_rate_per_1m: 80.0, cache_read_rate_per_1m: 20.0, cache_create_rate_per_1m: 20.0, cache_create_1h_rate_per_1m: 20.0 },
  { model: 'o3-mini', provider: 'openai', input_rate_per_1m: 1.10, output_rate_per_1m: 4.40, cache_read_rate_per_1m: 0.55, cache_create_rate_per_1m: 1.10, cache_create_1h_rate_per_1m: 1.10 },
  { model: 'o4-mini', provider: 'openai', input_rate_per_1m: 1.10, output_rate_per_1m: 4.40, cache_read_rate_per_1m: 0.275, cache_create_rate_per_1m: 1.10, cache_create_1h_rate_per_1m: 1.10 },
  { model: 'gpt-4-turbo-2024-04-09', provider: 'openai', input_rate_per_1m: 10.0, output_rate_per_1m: 30.0, cache_read_rate_per_1m: 10.0, cache_create_rate_per_1m: 10.0, cache_create_1h_rate_per_1m: 10.0 },
  { model: 'gpt-4-0613', provider: 'openai', input_rate_per_1m: 30.0, output_rate_per_1m: 60.0, cache_read_rate_per_1m: 30.0, cache_create_rate_per_1m: 30.0, cache_create_1h_rate_per_1m: 30.0 },
  { model: 'gpt-3.5-turbo', provider: 'openai', input_rate_per_1m: 0.50, output_rate_per_1m: 1.50, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 0.50, cache_create_1h_rate_per_1m: 0.50 },
  { model: 'gpt-3.5-turbo-0125', provider: 'openai', input_rate_per_1m: 0.50, output_rate_per_1m: 1.50, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 0.50, cache_create_1h_rate_per_1m: 0.50 },
  { model: 'gpt-3.5-turbo-1106', provider: 'openai', input_rate_per_1m: 1.0, output_rate_per_1m: 2.0, cache_read_rate_per_1m: 1.0, cache_create_rate_per_1m: 1.0, cache_create_1h_rate_per_1m: 1.0 },
  { model: 'gpt-3.5-turbo-instruct', provider: 'openai', input_rate_per_1m: 1.50, output_rate_per_1m: 2.0, cache_read_rate_per_1m: 1.50, cache_create_rate_per_1m: 1.50, cache_create_1h_rate_per_1m: 1.50 },
  { model: 'davinci-002', provider: 'openai', input_rate_per_1m: 2.0, output_rate_per_1m: 2.0, cache_read_rate_per_1m: 2.0, cache_create_rate_per_1m: 2.0, cache_create_1h_rate_per_1m: 2.0 },
  { model: 'babbage-002', provider: 'openai', input_rate_per_1m: 0.40, output_rate_per_1m: 0.40, cache_read_rate_per_1m: 0.40, cache_create_rate_per_1m: 0.40, cache_create_1h_rate_per_1m: 0.40 },

  // Anthropic (https://platform.claude.com/docs/en/about-claude/pricing)
  { model: 'claude-fable-5.1', provider: 'anthropic', input_rate_per_1m: 10.0, output_rate_per_1m: 50.0, cache_read_rate_per_1m: 0.25, cache_create_rate_per_1m: 12.5, cache_create_5m_rate_per_1m: 12.5, cache_create_1h_rate_per_1m: 20.0, batch_input_rate_per_1m: 5.0, batch_output_rate_per_1m: 25.0 },
  { model: 'claude-fable-5', provider: 'anthropic', input_rate_per_1m: 10.0, output_rate_per_1m: 50.0, cache_read_rate_per_1m: 1.0, cache_create_rate_per_1m: 12.5, cache_create_5m_rate_per_1m: 12.5, cache_create_1h_rate_per_1m: 20.0, batch_input_rate_per_1m: 5.0, batch_output_rate_per_1m: 25.0 },
  { model: 'claude-opus-5-5', provider: 'anthropic', input_rate_per_1m: 4.0, output_rate_per_1m: 20.0, cache_read_rate_per_1m: 0.20, cache_create_rate_per_1m: 5.0, cache_create_5m_rate_per_1m: 5.0, cache_create_1h_rate_per_1m: 8.0, batch_input_rate_per_1m: 2.0, batch_output_rate_per_1m: 10.0, input_rate_fast_per_1m: 8.0, output_rate_fast_per_1m: 40.0 },
  { model: 'claude-opus-5', provider: 'anthropic', input_rate_per_1m: 5.0, output_rate_per_1m: 25.0, cache_read_rate_per_1m: 0.5, cache_create_rate_per_1m: 6.25, cache_create_5m_rate_per_1m: 6.25, cache_create_1h_rate_per_1m: 10.0, batch_input_rate_per_1m: 2.5, batch_output_rate_per_1m: 12.5, input_rate_fast_per_1m: 10.0, output_rate_fast_per_1m: 50.0 },
  { model: 'claude-opus-4.8', provider: 'anthropic', input_rate_per_1m: 5.0, output_rate_per_1m: 25.0, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 6.25, cache_create_5m_rate_per_1m: 6.25, cache_create_1h_rate_per_1m: 10.0, batch_input_rate_per_1m: 2.50, batch_output_rate_per_1m: 12.50, input_rate_fast_per_1m: 10.0, output_rate_fast_per_1m: 50.0 },
  { model: 'claude-opus-4.7', provider: 'anthropic', input_rate_per_1m: 5.0, output_rate_per_1m: 25.0, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 6.25, cache_create_5m_rate_per_1m: 6.25, cache_create_1h_rate_per_1m: 10.0, batch_input_rate_per_1m: 2.50, batch_output_rate_per_1m: 12.50 },
  { model: 'claude-opus-4.6', provider: 'anthropic', input_rate_per_1m: 5.0, output_rate_per_1m: 25.0, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 6.25, cache_create_5m_rate_per_1m: 6.25, cache_create_1h_rate_per_1m: 10.0, batch_input_rate_per_1m: 2.50, batch_output_rate_per_1m: 12.50 },
  { model: 'claude-opus-4.5', provider: 'anthropic', input_rate_per_1m: 5.0, output_rate_per_1m: 25.0, cache_read_rate_per_1m: 0.50, cache_create_rate_per_1m: 6.25, cache_create_5m_rate_per_1m: 6.25, cache_create_1h_rate_per_1m: 10.0, batch_input_rate_per_1m: 2.50, batch_output_rate_per_1m: 12.50 },
  { model: 'claude-opus-4.1', provider: 'anthropic', input_rate_per_1m: 15.0, output_rate_per_1m: 75.0, cache_read_rate_per_1m: 1.50, cache_create_rate_per_1m: 18.75, cache_create_5m_rate_per_1m: 18.75, cache_create_1h_rate_per_1m: 30.0, batch_input_rate_per_1m: 7.50, batch_output_rate_per_1m: 37.50 },
  { model: 'claude-opus-4', provider: 'anthropic', input_rate_per_1m: 15.0, output_rate_per_1m: 75.0, cache_read_rate_per_1m: 1.50, cache_create_rate_per_1m: 18.75, cache_create_5m_rate_per_1m: 18.75, cache_create_1h_rate_per_1m: 30.0, batch_input_rate_per_1m: 7.50, batch_output_rate_per_1m: 37.50 },
  { model: 'claude-sonnet-5', provider: 'anthropic', input_rate_per_1m: 2.0, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 2.5, cache_create_5m_rate_per_1m: 2.5, cache_create_1h_rate_per_1m: 4.0, batch_input_rate_per_1m: 1.0, batch_output_rate_per_1m: 5.0 },
  { model: 'claude-sonnet-4.6', provider: 'anthropic', input_rate_per_1m: 3.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 0.30, cache_create_rate_per_1m: 3.75, cache_create_5m_rate_per_1m: 3.75, cache_create_1h_rate_per_1m: 6.0, batch_input_rate_per_1m: 1.50, batch_output_rate_per_1m: 7.50 },
  { model: 'claude-sonnet-4.5', provider: 'anthropic', input_rate_per_1m: 3.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 0.30, cache_create_rate_per_1m: 3.75, cache_create_5m_rate_per_1m: 3.75, cache_create_1h_rate_per_1m: 6.0, batch_input_rate_per_1m: 1.50, batch_output_rate_per_1m: 7.50 },
  { model: 'claude-sonnet-4', provider: 'anthropic', input_rate_per_1m: 3.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 0.30, cache_create_rate_per_1m: 3.75, cache_create_5m_rate_per_1m: 3.75, cache_create_1h_rate_per_1m: 6.0, batch_input_rate_per_1m: 1.50, batch_output_rate_per_1m: 7.50 },
  { model: 'claude-haiku-4.5', provider: 'anthropic', input_rate_per_1m: 1.0, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.1, cache_create_rate_per_1m: 1.25, cache_create_5m_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 2.0, batch_input_rate_per_1m: 0.5, batch_output_rate_per_1m: 2.5 },
  { model: 'claude-haiku-3.5', provider: 'anthropic', input_rate_per_1m: 0.80, output_rate_per_1m: 4.0, cache_read_rate_per_1m: 0.08, cache_create_rate_per_1m: 1.0, cache_create_5m_rate_per_1m: 1.0, cache_create_1h_rate_per_1m: 1.60, batch_input_rate_per_1m: 0.40, batch_output_rate_per_1m: 2.0 },
  { model: 'claude-3-5-sonnet', provider: 'anthropic', input_rate_per_1m: 3.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 0.3, cache_create_rate_per_1m: 3.75, cache_create_5m_rate_per_1m: 3.75, cache_create_1h_rate_per_1m: 6.0, batch_input_rate_per_1m: 1.5, batch_output_rate_per_1m: 7.5 },
  { model: 'claude-3-5-haiku', provider: 'anthropic', input_rate_per_1m: 0.8, output_rate_per_1m: 4.0, cache_read_rate_per_1m: 0.08, cache_create_rate_per_1m: 1.0, cache_create_5m_rate_per_1m: 1.0, cache_create_1h_rate_per_1m: 1.6, batch_input_rate_per_1m: 0.4, batch_output_rate_per_1m: 2.0 },
  { model: 'claude-3-opus', provider: 'anthropic', input_rate_per_1m: 15.0, output_rate_per_1m: 75.0, cache_read_rate_per_1m: 1.5, cache_create_rate_per_1m: 18.75, cache_create_5m_rate_per_1m: 18.75, cache_create_1h_rate_per_1m: 30.0, batch_input_rate_per_1m: 7.5, batch_output_rate_per_1m: 37.5 },
  { model: 'claude-3-haiku', provider: 'anthropic', input_rate_per_1m: 0.25, output_rate_per_1m: 1.25, cache_read_rate_per_1m: 0.025, cache_create_rate_per_1m: 0.3125, cache_create_5m_rate_per_1m: 0.3125, cache_create_1h_rate_per_1m: 0.5, batch_input_rate_per_1m: 0.125, batch_output_rate_per_1m: 0.625 },

  // Google Gemini (https://ai.google.dev/gemini-api/docs/pricing)
  { model: 'gemini-3.1-pro-preview', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gemini-3.6-flash', provider: 'google', input_rate_per_1m: 0.75, output_rate_per_1m: 3.75, cache_read_rate_per_1m: 0.1875, cache_create_rate_per_1m: 0.75, cache_create_1h_rate_per_1m: 0.75 },
  { model: 'gemini-2.5-pro', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gemini-2.5-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075, cache_create_1h_rate_per_1m: 0.075 },
  { model: 'gemini-2.0-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075, cache_create_1h_rate_per_1m: 0.075 },
  { model: 'gemini-1.5-pro', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gemini-1.5-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075, cache_create_1h_rate_per_1m: 0.075 },

  // DeepSeek (https://api-docs.deepseek.com/quick_start/pricing)
  { 
    model: 'deepseek-v4-pro', 
    provider: 'deepseek', 
    input_rate_per_1m: 0.66, 
    output_rate_per_1m: 1.98, 
    cache_read_rate_per_1m: 0.022, 
    cache_create_rate_per_1m: 0.66,
    cache_create_1h_rate_per_1m: 0.66,
    input_rate_peak: 1.32,
    output_rate_peak: 3.96,
    cache_read_rate_peak: 0.044
  },
  { 
    model: 'deepseek-v4-flash', 
    provider: 'deepseek', 
    input_rate_per_1m: 0.22, 
    output_rate_per_1m: 0.66, 
    cache_read_rate_per_1m: 0.007, 
    cache_create_rate_per_1m: 0.22,
    cache_create_1h_rate_per_1m: 0.22,
    input_rate_peak: 0.44,
    output_rate_peak: 1.32,
    cache_read_rate_peak: 0.014
  },
  { 
    model: 'deepseek-v4-flash-vision-exp', 
    provider: 'deepseek', 
    input_rate_per_1m: 0.22, 
    output_rate_per_1m: 0.66, 
    cache_read_rate_per_1m: 0.007, 
    cache_create_rate_per_1m: 0.22,
    cache_create_1h_rate_per_1m: 0.22,
    input_rate_peak: 0.44,
    output_rate_peak: 1.32,
    cache_read_rate_peak: 0.014
  },

  // Zhipu AI (GLM) (https://open.bigmodel.cn/pricing)
  { model: 'glm-5.2', provider: 'zhipu', input_rate_per_1m: 1.4, output_rate_per_1m: 4.4, cache_read_rate_per_1m: 0.7, cache_create_rate_per_1m: 1.4, cache_create_1h_rate_per_1m: 1.4 },

  // Modal / Moonshot Kimi (https://platform.moonshot.cn/pricing)
  { model: 'moonshotai/kimi-k3', provider: 'modal', input_rate_per_1m: 5.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 1.75, cache_create_rate_per_1m: 5.0, cache_create_1h_rate_per_1m: 5.0 },

  // AWS Bedrock (https://aws.amazon.com/bedrock/pricing/)
  { model: 'us.amazon.nova-pro-v1:0', provider: 'amazon', input_rate_per_1m: 0.8, output_rate_per_1m: 3.2, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 0.8, cache_create_1h_rate_per_1m: 0.8 },
  { model: 'amazon.nova-pro-v1:0', provider: 'amazon', input_rate_per_1m: 0.8, output_rate_per_1m: 3.2, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 0.8, cache_create_1h_rate_per_1m: 0.8 },
  { model: 'nova-pro', provider: 'amazon', input_rate_per_1m: 0.8, output_rate_per_1m: 3.2, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 0.8, cache_create_1h_rate_per_1m: 0.8 },

  // Google Gemini (Verified live from ai.google.dev/gemini-api/docs/pricing)
  // 1. Pro Models (200k threshold split tier)
  {
    model: 'gemini-3.1-pro-preview',
    provider: 'google',
    input_rate_per_1m: 2.0,
    output_rate_per_1m: 12.0,
    cache_read_rate_per_1m: 0.20,
    cache_create_rate_per_1m: 2.0,
    cache_create_5m_rate_per_1m: 2.0,
    cache_create_1h_rate_per_1m: 2.0,
    input_rate_long_per_1m: 4.0,
    output_rate_long_per_1m: 18.0,
    cache_read_rate_long_per_1m: 0.40,
    cache_create_rate_long_per_1m: 4.0,
    cache_create_5m_rate_long_per_1m: 4.0,
    cache_create_1h_rate_long_per_1m: 4.0,
    long_context_threshold_tokens: 200000,
    batch_input_rate_per_1m: 1.0,
    batch_output_rate_per_1m: 6.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active frontier reasoning model (Verified live from ai.google.dev/gemini-api/docs/pricing). Long-context threshold 200k tokens ($4.00/$18.00, cache read $0.40). Storage: $4.50/1M tokens/hour.'
  },
  {
    model: 'gemini-2.5-pro',
    provider: 'google',
    input_rate_per_1m: 1.25,
    output_rate_per_1m: 10.0,
    cache_read_rate_per_1m: 0.125,
    cache_create_rate_per_1m: 1.25,
    cache_create_5m_rate_per_1m: 1.25,
    cache_create_1h_rate_per_1m: 1.25,
    input_rate_long_per_1m: 2.50,
    output_rate_long_per_1m: 15.0,
    cache_read_rate_long_per_1m: 0.25,
    cache_create_rate_long_per_1m: 2.50,
    cache_create_5m_rate_long_per_1m: 2.50,
    cache_create_1h_rate_long_per_1m: 2.50,
    long_context_threshold_tokens: 200000,
    batch_input_rate_per_1m: 0.625,
    batch_output_rate_per_1m: 5.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Restricted to existing customer keys (Verified live from ai.google.dev/gemini-api/docs/pricing). Long-context threshold 200k tokens ($2.50/$15.00, cache read $0.25). Storage: $4.50/1M tokens/hour.'
  },
  {
    model: 'gemini-1.5-pro',
    provider: 'google',
    input_rate_per_1m: 1.25,
    output_rate_per_1m: 5.00,
    cache_read_rate_per_1m: 0.3125,
    cache_create_rate_per_1m: 1.25,
    cache_create_5m_rate_per_1m: 1.25,
    cache_create_1h_rate_per_1m: 1.25,
    batch_input_rate_per_1m: 0.625,
    batch_output_rate_per_1m: 2.50,
    lifecycle_status: 'retired',
    lifecycle_notes: 'Permanently retired by Google (API returns HTTP 404)'
  },
  // 2. Flash Models
  {
    model: 'gemini-3.8-flash',
    provider: 'google',
    input_rate_per_1m: 0.75,
    output_rate_per_1m: 3.75,
    cache_read_rate_per_1m: 0.075,
    cache_create_rate_per_1m: 0.75,
    cache_create_5m_rate_per_1m: 0.75,
    cache_create_1h_rate_per_1m: 0.75,
    batch_input_rate_per_1m: 0.375,
    batch_output_rate_per_1m: 1.875,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active flagship Flash model (Verified live from ai.google.dev/gemini-api/docs/pricing). Storage: $0.50/1M tokens/hour. [SCHEDULED PRICE STEP: Jan 1, 2027 -> Input: $1.50, Output: $7.50, Cache Read: $0.15, Storage: $1.00/1M tokens/hour, Batch: $0.75/$3.75]'
  },
  {
    model: 'gemini-3.7-flash',
    provider: 'google',
    input_rate_per_1m: 0.75,
    output_rate_per_1m: 3.75,
    cache_read_rate_per_1m: 0.075,
    cache_create_rate_per_1m: 0.75,
    cache_create_5m_rate_per_1m: 0.75,
    cache_create_1h_rate_per_1m: 0.75,
    batch_input_rate_per_1m: 0.375,
    batch_output_rate_per_1m: 1.875,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active high-speed Flash model (Verified live from ai.google.dev/gemini-api/docs/pricing). Storage: $0.50/1M tokens/hour. [SCHEDULED PRICE STEP: Jan 1, 2027 -> Input: $1.50, Output: $7.50, Cache Read: $0.15, Storage: $1.00/1M tokens/hour, Batch: $0.75/$3.75]'
  },
  {
    model: 'gemini-3.6-flash',
    provider: 'google',
    input_rate_per_1m: 0.75,
    output_rate_per_1m: 3.75,
    cache_read_rate_per_1m: 0.075,
    cache_create_rate_per_1m: 0.75,
    cache_create_5m_rate_per_1m: 0.75,
    cache_create_1h_rate_per_1m: 0.75,
    batch_input_rate_per_1m: 0.375,
    batch_output_rate_per_1m: 1.875,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active flagship multimodal model (HTTP 200 confirmed). Verified live from ai.google.dev/gemini-api/docs/pricing.'
  },
  {
    model: 'gemini-3.5-flash',
    provider: 'google',
    input_rate_per_1m: 1.50,
    output_rate_per_1m: 9.00,
    cache_read_rate_per_1m: 0.15,
    cache_create_rate_per_1m: 1.50,
    cache_create_5m_rate_per_1m: 1.50,
    cache_create_1h_rate_per_1m: 1.50,
    batch_input_rate_per_1m: 0.75,
    batch_output_rate_per_1m: 4.50,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active Flash model (Verified live from ai.google.dev/gemini-api/docs/pricing). Storage: $1.00/1M tokens/hour. Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-3-flash-preview',
    provider: 'google',
    input_rate_per_1m: 0.50,
    output_rate_per_1m: 3.00,
    cache_read_rate_per_1m: 0.05,
    cache_create_rate_per_1m: 0.50,
    cache_create_5m_rate_per_1m: 0.50,
    cache_create_1h_rate_per_1m: 0.50,
    batch_input_rate_per_1m: 0.25,
    batch_output_rate_per_1m: 1.50,
    lifecycle_status: 'live',
    lifecycle_notes: 'Baseline Flash preview model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text rate priced ($0.50 in / $3.00 out / $0.05 cache read). Audio input is $1.00 / cache $0.10. Storage: $1.00/1M tokens/hour. Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-2.5-flash',
    provider: 'google',
    input_rate_per_1m: 0.075,
    output_rate_per_1m: 0.30,
    cache_read_rate_per_1m: 0.0188,
    cache_create_rate_per_1m: 0.075,
    cache_create_5m_rate_per_1m: 0.075,
    cache_create_1h_rate_per_1m: 0.075,
    batch_input_rate_per_1m: 0.0375,
    batch_output_rate_per_1m: 0.15,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Restricted to existing customer keys; unavailable to new keys'
  },
  {
    model: 'gemini-2.0-flash',
    provider: 'google',
    input_rate_per_1m: 0.075,
    output_rate_per_1m: 0.30,
    cache_read_rate_per_1m: 0.0188,
    cache_create_rate_per_1m: 0.075,
    cache_create_5m_rate_per_1m: 0.075,
    cache_create_1h_rate_per_1m: 0.075,
    batch_input_rate_per_1m: 0.0375,
    batch_output_rate_per_1m: 0.15,
    lifecycle_status: 'retired',
    lifecycle_notes: 'Permanently retired by Google (API returns HTTP 404)'
  },
  {
    model: 'gemini-1.5-flash',
    provider: 'google',
    input_rate_per_1m: 0.075,
    output_rate_per_1m: 0.30,
    cache_read_rate_per_1m: 0.0188,
    cache_create_rate_per_1m: 0.075,
    cache_create_5m_rate_per_1m: 0.075,
    cache_create_1h_rate_per_1m: 0.075,
    batch_input_rate_per_1m: 0.0375,
    batch_output_rate_per_1m: 0.15,
    lifecycle_status: 'retired',
    lifecycle_notes: 'Permanently retired by Google (API returns HTTP 404)'
  },
  // 3. Flash-Lite Models
  {
    model: 'gemini-3.5-flash-lite',
    provider: 'google',
    input_rate_per_1m: 0.30,
    output_rate_per_1m: 2.50,
    cache_read_rate_per_1m: 0.03,
    cache_create_rate_per_1m: 0.30,
    cache_create_5m_rate_per_1m: 0.30,
    cache_create_1h_rate_per_1m: 0.30,
    batch_input_rate_per_1m: 0.15,
    batch_output_rate_per_1m: 1.25,
    lifecycle_status: 'live',
    lifecycle_notes: 'Cost-efficient Flash-Lite model (Verified live from ai.google.dev/gemini-api/docs/pricing). Storage: $1.00/1M tokens/hour. Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-3.1-flash-lite',
    provider: 'google',
    input_rate_per_1m: 0.25,
    output_rate_per_1m: 1.50,
    cache_read_rate_per_1m: 0.025,
    cache_create_rate_per_1m: 0.25,
    cache_create_5m_rate_per_1m: 0.25,
    cache_create_1h_rate_per_1m: 0.25,
    batch_input_rate_per_1m: 0.125,
    batch_output_rate_per_1m: 0.75,
    lifecycle_status: 'live',
    lifecycle_notes: 'Cost-efficient Flash-Lite model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text rate priced ($0.25 in / $1.50 out / $0.025 cache read). Audio input is $0.50 / cache $0.05. Storage: $1.00/1M tokens/hour. Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-2.5-flash-lite',
    provider: 'google',
    input_rate_per_1m: 0.10,
    output_rate_per_1m: 0.40,
    cache_read_rate_per_1m: 0.01,
    cache_create_rate_per_1m: 0.10,
    cache_create_5m_rate_per_1m: 0.10,
    cache_create_1h_rate_per_1m: 0.10,
    batch_input_rate_per_1m: 0.05,
    batch_output_rate_per_1m: 0.20,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Small cost-effective Flash-Lite model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text rate priced ($0.10 in / $0.40 out / $0.01 cache read). Audio input is $0.30 / cache $0.03. Storage: $1.00/1M tokens/hour. Retiring October 16, 2026 (status set to deprecated). Confirmed no scheduled 2027 price step.'
  },
  // 4. Embedding Models
  {
    model: 'gemini-embedding-2',
    provider: 'google',
    input_rate_per_1m: 0.20,
    output_rate_per_1m: 0.00,
    cache_read_rate_per_1m: null,
    cache_create_rate_per_1m: null,
    cache_create_5m_rate_per_1m: null,
    cache_create_1h_rate_per_1m: null,
    batch_input_rate_per_1m: 0.10,
    batch_output_rate_per_1m: 0.00,
    lifecycle_status: 'live',
    lifecycle_notes: 'Multimodal embedding model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text input rate only ($0.20/1M tokens, batch $0.10/1M tokens). Context caching is not supported or documented for embeddings (cache columns set to NULL). Unpriced non-text modalities on live docs: Image $0.45/1M, Audio $6.50/1M, Video $12.00/1M tokens.'
  }
];

function populateFallbackPricing(targetMap) {
  for (const item of FALLBACK_PRICING) {
    const rate5m = item.cache_create_5m_rate_per_1m != null ? parseFloat(item.cache_create_5m_rate_per_1m) : (item.cache_create_rate_per_1m != null ? parseFloat(item.cache_create_rate_per_1m) : null);
    const rate1h = item.cache_create_1h_rate_per_1m != null 
      ? parseFloat(item.cache_create_1h_rate_per_1m) 
      : (item.provider === 'anthropic' ? parseFloat(item.input_rate_per_1m) * 2.0 : rate5m);

    targetMap.set(item.model.toLowerCase(), {
      model: item.model,
      provider: item.provider,
      input_rate_per_1m: parseFloat(item.input_rate_per_1m),
      output_rate_per_1m: parseFloat(item.output_rate_per_1m),
      cache_read_rate_per_1m: item.cache_read_rate_per_1m != null ? parseFloat(item.cache_read_rate_per_1m) : null,
      cache_create_rate_per_1m: rate5m,
      cache_create_5m_rate_per_1m: rate5m,
      cache_create_1h_rate_per_1m: rate1h,
      batch_input_rate_per_1m: item.batch_input_rate_per_1m != null ? parseFloat(item.batch_input_rate_per_1m) : null,
      batch_output_rate_per_1m: item.batch_output_rate_per_1m != null ? parseFloat(item.batch_output_rate_per_1m) : null,
      input_rate_fast_per_1m: item.input_rate_fast_per_1m != null ? parseFloat(item.input_rate_fast_per_1m) : null,
      output_rate_fast_per_1m: item.output_rate_fast_per_1m != null ? parseFloat(item.output_rate_fast_per_1m) : null,
      input_rate_long_per_1m: item.input_rate_long_per_1m != null ? parseFloat(item.input_rate_long_per_1m) : null,
      output_rate_long_per_1m: item.output_rate_long_per_1m != null ? parseFloat(item.output_rate_long_per_1m) : null,
      cache_read_rate_long_per_1m: item.cache_read_rate_long_per_1m != null ? parseFloat(item.cache_read_rate_long_per_1m) : null,
      cache_create_rate_long_per_1m: item.cache_create_rate_long_per_1m != null ? parseFloat(item.cache_create_rate_long_per_1m) : null,
      cache_create_5m_rate_long_per_1m: item.cache_create_5m_rate_long_per_1m != null ? parseFloat(item.cache_create_5m_rate_long_per_1m) : null,
      cache_create_1h_rate_long_per_1m: item.cache_create_1h_rate_long_per_1m != null ? parseFloat(item.cache_create_1h_rate_long_per_1m) : null,
      long_context_threshold_tokens: item.long_context_threshold_tokens != null ? parseInt(item.long_context_threshold_tokens, 10) : null,
      input_rate_peak: item.input_rate_peak != null ? parseFloat(item.input_rate_peak) : null,
      output_rate_peak: item.output_rate_peak != null ? parseFloat(item.output_rate_peak) : null,
      cache_read_rate_peak: item.cache_read_rate_peak != null ? parseFloat(item.cache_read_rate_peak) : null
    });
  }
}

// Initialize with fallback rates immediately
populateFallbackPricing(pricingCache);

/**
 * Loads or refreshes the in-memory cache from public.model_pricing
 */
export async function loadModelPricing() {
  try {
    let res;
    try {
      res = await query(`
        SELECT model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
               COALESCE(cache_create_5m_rate_per_1m, cache_create_rate_per_1m) as cache_create_5m_rate_per_1m,
               COALESCE(cache_create_1h_rate_per_1m, cache_create_rate_per_1m) as cache_create_1h_rate_per_1m,
               batch_input_rate_per_1m, batch_output_rate_per_1m,
               input_rate_fast_per_1m, output_rate_fast_per_1m,
               input_rate_long_per_1m, output_rate_long_per_1m, cache_read_rate_long_per_1m,
               cache_create_rate_long_per_1m, cache_create_5m_rate_long_per_1m, cache_create_1h_rate_long_per_1m,
               long_context_threshold_tokens,
               input_rate_peak, output_rate_peak, cache_read_rate_peak
        FROM public.model_pricing
        WHERE effective_until IS NULL OR effective_until > NOW()
      `);
    } catch (colErr) {
      try {
        // Fallback if migration 070 hasn't run yet in production DB
        res = await query(`
          SELECT model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
                 COALESCE(cache_create_5m_rate_per_1m, cache_create_rate_per_1m) as cache_create_5m_rate_per_1m,
                 COALESCE(cache_create_1h_rate_per_1m, cache_create_rate_per_1m) as cache_create_1h_rate_per_1m,
                 batch_input_rate_per_1m, batch_output_rate_per_1m,
                 input_rate_long_per_1m, output_rate_long_per_1m, cache_read_rate_long_per_1m,
                 cache_create_rate_long_per_1m, cache_create_5m_rate_long_per_1m, cache_create_1h_rate_long_per_1m,
                 long_context_threshold_tokens,
                 input_rate_peak, output_rate_peak, cache_read_rate_peak
          FROM public.model_pricing
          WHERE effective_until IS NULL OR effective_until > NOW()
        `);
      } catch (colErr068) {
        try {
          // Fallback if migration 068 hasn't run yet in production DB
          res = await query(`
            SELECT model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
                   COALESCE(cache_create_5m_rate_per_1m, cache_create_rate_per_1m) as cache_create_5m_rate_per_1m,
                   COALESCE(cache_create_1h_rate_per_1m, cache_create_rate_per_1m) as cache_create_1h_rate_per_1m,
                   input_rate_long_per_1m, output_rate_long_per_1m, cache_read_rate_long_per_1m,
                   cache_create_rate_long_per_1m, cache_create_5m_rate_long_per_1m, cache_create_1h_rate_long_per_1m,
                   long_context_threshold_tokens,
                   input_rate_peak, output_rate_peak, cache_read_rate_peak
            FROM public.model_pricing
            WHERE effective_until IS NULL OR effective_until > NOW()
          `);
        } catch (colErr2) {
          // Fallback if migration 067 hasn't run yet in production DB
          res = await query(`
            SELECT model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
                   COALESCE(cache_create_5m_rate_per_1m, cache_create_rate_per_1m) as cache_create_5m_rate_per_1m,
                   COALESCE(cache_create_1h_rate_per_1m, cache_create_rate_per_1m) as cache_create_1h_rate_per_1m,
                   input_rate_peak, output_rate_peak, cache_read_rate_peak
            FROM public.model_pricing
            WHERE effective_until IS NULL OR effective_until > NOW()
          `);
        }
      }
    }

    if (res && res.rows && res.rows.length > 0) {
      const newCache = new Map();
      populateFallbackPricing(newCache);
      for (const row of res.rows) {
        const rate5m = row.cache_create_5m_rate_per_1m != null
          ? parseFloat(row.cache_create_5m_rate_per_1m)
          : (row.cache_create_rate_per_1m != null ? parseFloat(row.cache_create_rate_per_1m) : null);
        const rate1h = row.cache_create_1h_rate_per_1m != null
          ? parseFloat(row.cache_create_1h_rate_per_1m)
          : (rate5m != null ? (row.provider === 'anthropic' ? parseFloat(row.input_rate_per_1m) * 2.0 : rate5m) : null);

        const fallbackEntry = newCache.get(row.model.toLowerCase());

        newCache.set(row.model.toLowerCase(), {
          model: row.model,
          provider: row.provider,
          input_rate_per_1m: parseFloat(row.input_rate_per_1m),
          output_rate_per_1m: parseFloat(row.output_rate_per_1m),
          cache_read_rate_per_1m: row.cache_read_rate_per_1m != null ? parseFloat(row.cache_read_rate_per_1m) : null,
          cache_create_rate_per_1m: rate5m,
          cache_create_5m_rate_per_1m: rate5m,
          cache_create_1h_rate_per_1m: rate1h,
          batch_input_rate_per_1m: row.batch_input_rate_per_1m != null ? parseFloat(row.batch_input_rate_per_1m) : (fallbackEntry?.batch_input_rate_per_1m ?? null),
          batch_output_rate_per_1m: row.batch_output_rate_per_1m != null ? parseFloat(row.batch_output_rate_per_1m) : (fallbackEntry?.batch_output_rate_per_1m ?? null),
          input_rate_fast_per_1m: row.input_rate_fast_per_1m != null ? parseFloat(row.input_rate_fast_per_1m) : (fallbackEntry?.input_rate_fast_per_1m ?? null),
          output_rate_fast_per_1m: row.output_rate_fast_per_1m != null ? parseFloat(row.output_rate_fast_per_1m) : (fallbackEntry?.output_rate_fast_per_1m ?? null),
          input_rate_long_per_1m: row.input_rate_long_per_1m != null ? parseFloat(row.input_rate_long_per_1m) : (fallbackEntry?.input_rate_long_per_1m ?? null),
          output_rate_long_per_1m: row.output_rate_long_per_1m != null ? parseFloat(row.output_rate_long_per_1m) : (fallbackEntry?.output_rate_long_per_1m ?? null),
          cache_read_rate_long_per_1m: row.cache_read_rate_long_per_1m != null ? parseFloat(row.cache_read_rate_long_per_1m) : (fallbackEntry?.cache_read_rate_long_per_1m ?? null),
          cache_create_rate_long_per_1m: row.cache_create_rate_long_per_1m != null ? parseFloat(row.cache_create_rate_long_per_1m) : (fallbackEntry?.cache_create_rate_long_per_1m ?? null),
          cache_create_5m_rate_long_per_1m: row.cache_create_5m_rate_long_per_1m != null ? parseFloat(row.cache_create_5m_rate_long_per_1m) : (fallbackEntry?.cache_create_5m_rate_long_per_1m ?? null),
          cache_create_1h_rate_long_per_1m: row.cache_create_1h_rate_long_per_1m != null ? parseFloat(row.cache_create_1h_rate_long_per_1m) : (fallbackEntry?.cache_create_1h_rate_long_per_1m ?? null),
          long_context_threshold_tokens: row.long_context_threshold_tokens != null ? parseInt(row.long_context_threshold_tokens, 10) : (fallbackEntry?.long_context_threshold_tokens ?? null),
          input_rate_peak: row.input_rate_peak != null ? parseFloat(row.input_rate_peak) : null,
          output_rate_peak: row.output_rate_peak != null ? parseFloat(row.output_rate_peak) : null,
          cache_read_rate_peak: row.cache_read_rate_peak != null ? parseFloat(row.cache_read_rate_peak) : null
        });
      }
      pricingCache = newCache;
      isInitialized = true;
    }
  } catch (err) {
    console.warn('[ModelPricingService] Failed to load model pricing from DB, using fallback cache:', err.message);
  }
}

// Trigger initial load asynchronously
loadModelPricing().catch(() => {});

/**
 * Evaluates whether a given timestamp falls within DeepSeek's off-peak window.
 * Schedule: Beijing Time (UTC+8) 00:30–08:30 is off-peak -> UTC 16:30–00:30.
 *
 * @param {number|Date|string} [timestamp=Date.now()] - Timestamp to evaluate
 * @returns {boolean} True if off-peak, false if peak
 */
export function isDeepSeekOffPeak(timestamp = Date.now()) {
  const date = (typeof timestamp === 'number' || typeof timestamp === 'string')
    ? new Date(timestamp)
    : (timestamp instanceof Date ? timestamp : new Date());

  if (isNaN(date.getTime())) return false; // Fail safe to standard peak on invalid date

  const utcHours = date.getUTCHours();
  const utcMinutes = date.getUTCMinutes();
  const utcSeconds = date.getUTCSeconds();
  const totalUtcSeconds = (utcHours * 3600) + (utcMinutes * 60) + utcSeconds;

  // 16:30:00 UTC = 59,400 seconds (16 * 3600 + 30 * 60)
  // 00:30:00 UTC = 1,800 seconds  (0 * 3600 + 30 * 60)
  // Off-peak spans across midnight: [16:30:00 through 23:59:59] OR [00:00:00 through 00:30:00]
  return totalUtcSeconds >= 59400 || totalUtcSeconds <= 1800;
}

/**
 * Returns all active model pricing records
 */
export function getAllModelPricing() {
  return Array.from(pricingCache.values());
}

/**
 * Force reload pricing from DB
 */
export async function reloadPricingCache() {
  await loadModelPricing();
  return getAllModelPricing();
}

/**
 * Resets pricing cache to hardcoded verified fallback definitions (useful for test isolation)
 */
export function resetToFallbackPricing() {
  const newCache = new Map();
  populateFallbackPricing(newCache);
  pricingCache = newCache;
  return getAllModelPricing();
}

/**
 * Canonical pricing function used across the entire application.
 * Returns rates per individual token (i.e. rate_per_1m / 1,000,000).
 * Supports:
 * - Dynamic peak / off-peak time-of-day billing for DeepSeek
 * - Long-context repricing when inputTokens exceeds long_context_threshold_tokens (full request repriced per OpenAI docs)
 * - Cache TTL tiers (5m vs 1h)
 *
 * @param {string} model - Name or ID of the model
 * @param {string} [provider] - Optional provider hint
 * @param {number|Date|string|object} [timestamp=Date.now()] - Request timestamp or options object
 * @param {string|number} [cacheTtl='5m'] - Cache TTL ('5m' or '1h') or inputTokens if 4th arg
 * @param {number} [inputTokens=0] - Total input tokens of request (used to evaluate long-context tier)
 * @returns {{ inputRate: number, cacheReadRate: number, cacheCreateRate: number, cacheCreateRate5m: number, cacheCreateRate1h: number, outputRate: number, isPeak: boolean, isLongContext?: boolean, isFallbackRate: boolean }}
 */
export function getModelRates(model, provider, timestamp = Date.now(), cacheTtl = '5m', inputTokens = 0, servedSpeed = 'standard') {
  const m = (model || '').toLowerCase().trim();

  let effectiveTimestamp = Date.now();
  let effectiveCacheTtl = '5m';
  let effectiveInputTokens = 0;
  let effectiveServedSpeed = 'standard';

  if (typeof timestamp === 'object' && timestamp !== null && !(timestamp instanceof Date)) {
    if (timestamp.timestamp !== undefined) effectiveTimestamp = timestamp.timestamp;
    if (timestamp.cacheTtl !== undefined) effectiveCacheTtl = timestamp.cacheTtl;
    if (timestamp.inputTokens !== undefined) effectiveInputTokens = Number(timestamp.inputTokens) || 0;
    if (timestamp.speed !== undefined) effectiveServedSpeed = timestamp.speed;
    if (timestamp.servedSpeed !== undefined) effectiveServedSpeed = timestamp.servedSpeed;
  } else {
    if (timestamp !== undefined && timestamp !== null) {
      effectiveTimestamp = timestamp;
    }
    if (typeof cacheTtl === 'number') {
      effectiveInputTokens = cacheTtl;
      effectiveCacheTtl = '5m';
    } else {
      if (cacheTtl) effectiveCacheTtl = cacheTtl;
      if (inputTokens) effectiveInputTokens = Number(inputTokens) || 0;
    }
    if (servedSpeed !== undefined && servedSpeed !== null) {
      effectiveServedSpeed = servedSpeed;
    }
  }

  const isFastRequested = String(effectiveServedSpeed || '').toLowerCase().trim() === 'fast';
  const is1h = (effectiveCacheTtl || '').toLowerCase().trim() === '1h';

  let matchedEntry = null;

  // 1. Direct exact match in pricing cache
  if (pricingCache.has(m)) {
    matchedEntry = pricingCache.get(m);
  } else {
    // 2. Exact match with provider prefix stripped (e.g. 'openai/gpt-6-astra' -> 'gpt-6-astra')
    const strippedModel = m.includes('/') ? m.split('/').slice(1).join('/') : m;
    if (pricingCache.has(strippedModel)) {
      matchedEntry = pricingCache.get(strippedModel);
    }
  }

  // 3. Fallback Provider-Scoped Family / Alias Matching if no direct key matched
  if (!matchedEntry) {
    let prov = (provider || '').toLowerCase().trim();
    if (m.startsWith('us.amazon.') || m.startsWith('amazon.') || m.includes('nova-') || m.includes('amazon.nova')) {
      prov = 'amazon';
    } else if (m.startsWith('us.anthropic.') || m.startsWith('anthropic.') || m.includes('claude-')) {
      prov = 'anthropic';
    } else if (m.startsWith('meta.') || m.startsWith('us.meta.') || m.includes('llama')) {
      prov = 'meta';
    } else if (m.startsWith('mistral.') || m.startsWith('us.mistral.') || m.includes('mixtral') || m.includes('mistral')) {
      prov = 'mistral';
    } else if (m.startsWith('gemini-') || m.includes('google/')) {
      prov = 'google';
    } else if (m.startsWith('deepseek-') || m.includes('deepseek/')) {
      prov = 'deepseek';
    } else if (!prov || prov === 'openai-compatible' || prov === 'anthropic-compatible' || prov === 'gemini-compatible' || prov === 'ai-gateway') {
      if (m.startsWith('gpt-') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4') || m.startsWith('davinci') || m.startsWith('babbage')) {
        prov = 'openai';
      } else if (m.includes('glm-') || m.includes('z-ai/')) {
        prov = 'zhipu';
      } else if (m.includes('kimi') || m.includes('moonshot')) {
        prov = 'moonshot';
      }
    }

    // PROVIDER-SCOPED MATCHING ONLY — PREVENTS CROSS-PROVIDER MATCHING
    if (prov === 'anthropic') {
      // 1. Fable Family (5.1 before 5)
      if (/fable[-_.]?5[-_.]1/i.test(m)) {
        matchedEntry = pricingCache.get('claude-fable-5.1');
      } else if ((/fable[-_.]?5(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('fable-5')) 
                 && !/fable[-_.]?5[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-fable-5');
      }
      // 2. Opus 5 Family
      else if ((/opus[-_.]?5[-_.]5(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('opus-5-5') || m.endsWith('opus-5.5')) 
          && !/opus[-_.]?5[-_.]5[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-5-5');
      } else if ((/opus[-_.]?5(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('opus-5')) 
                 && !/opus[-_.]?5[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-5');
      }
      // 3. Opus 4 Family (Order: 4.8, 4.7, 4.6, 4.5, 4.1, then base 4)
      else if (/opus[-_.]?4[-_.]8/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-4.8');
      } else if (/opus[-_.]?4[-_.]7/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-4.7');
      } else if (/opus[-_.]?4[-_.]6/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-4.6');
      } else if (/opus[-_.]?4[-_.]5/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-4.5');
      } else if (/opus[-_.]?4[-_.]1/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-4.1');
      } else if ((/opus[-_.]?4(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('opus-4'))
                 && !/opus[-_.]?4[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-4');
      }
      // 4. Sonnet 5 Family
      else if ((/sonnet[-_.]?5(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('sonnet-5')) 
                 && !/sonnet[-_.]?5[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-sonnet-5');
      }
      // 5. Sonnet 4 Family (Order: 4.6, 4.5, then base 4)
      else if (/sonnet[-_.]?4[-_.]6/i.test(m)) {
        matchedEntry = pricingCache.get('claude-sonnet-4.6');
      } else if (/sonnet[-_.]?4[-_.]5/i.test(m)) {
        matchedEntry = pricingCache.get('claude-sonnet-4.5');
      } else if ((/sonnet[-_.]?4(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('sonnet-4'))
                 && !/sonnet[-_.]?4[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-sonnet-4');
      }
      // 6. Haiku Family
      else if (m.includes('haiku-4.5') || m.includes('haiku-4-5')) {
        matchedEntry = pricingCache.get('claude-haiku-4.5');
      } else if (/haiku[-_.]?3[-_.]5/i.test(m) || m.includes('3-5-haiku') || m.includes('3.5-haiku')) {
        matchedEntry = pricingCache.get('claude-haiku-3.5') || pricingCache.get('claude-3-5-haiku');
      }
      // 7. Claude 3 Generation
      else if (m.includes('3-5-sonnet') || m.includes('3.5-sonnet')) {
        matchedEntry = pricingCache.get('claude-3-5-sonnet');
      } else if (m.includes('3-opus') || m.includes('3.0-opus')) {
        matchedEntry = pricingCache.get('claude-3-opus');
      } else if (m.includes('3-haiku') || m.includes('3.0-haiku')) {
        matchedEntry = pricingCache.get('claude-3-haiku');
      }
    } else if (prov === 'google') {
      // 1. Specific Flash-Lite models first (prevents substring collision with parent -flash models)
      if (/gemini[-_.]?3[-_.]5[-_.]flash[-_.]lite/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3.5-flash-lite');
      } else if (/gemini[-_.]?3[-_.]1[-_.]flash[-_.]lite/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3.1-flash-lite');
      } else if (/gemini[-_.]?2[-_.]5[-_.]flash[-_.]lite/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-2.5-flash-lite');
      }
      // 2. Specific Flash models (negative lookahead (?![-_.]?lite) prevents matching -lite)
      else if (/gemini[-_.]?3[-_.]8[-_.]flash/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3.8-flash');
      } else if (/gemini[-_.]?3[-_.]7[-_.]flash/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3.7-flash');
      } else if (/gemini[-_.]?3[-_.]6[-_.]flash/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3.6-flash');
      } else if (/gemini[-_.]?3[-_.]5[-_.]flash(?![-_.]?lite)/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3.5-flash');
      } else if (/gemini[-_.]?3(?:[-_.]0)?[-_.]flash(?:[-_.]preview)?(?![-_.]?lite)/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3-flash-preview');
      } else if (/gemini[-_.]?2[-_.]5[-_.]flash(?![-_.]?lite)/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-2.5-flash');
      } else if (/gemini[-_.]?2(?:[-_.]0)?[-_.]flash(?![-_.]?lite)/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-2.0-flash');
      } else if (/gemini[-_.]?1[-_.]5[-_.]flash(?![-_.]?lite)/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-1.5-flash');
      }
      // 3. Pro models
      else if (/gemini[-_.]?3[-_.]1[-_.]pro/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-3.1-pro-preview');
      } else if (/gemini[-_.]?2[-_.]5[-_.]pro/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-2.5-pro');
      } else if (/gemini[-_.]?1[-_.]5[-_.]pro/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-1.5-pro');
      }
      // 4. Embedding models
      else if (/gemini[-_.]embedding[-_.]2/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-embedding-2');
      } else if (/gemini[-_.]embedding/i.test(m)) {
        matchedEntry = pricingCache.get('gemini-embedding-001') || pricingCache.get('gemini-embedding-2');
      }
    } else if (prov === 'openai') {
      // 1. GPT-6 Family
      if (m.includes('gpt-6-astra') || m.includes('astra')) {
        matchedEntry = pricingCache.get('gpt-6-astra');
      } else if (m.includes('gpt-6-sol')) {
        matchedEntry = pricingCache.get('gpt-6-sol');
      } else if (m.includes('gpt-6-luna')) {
        matchedEntry = pricingCache.get('gpt-6-luna');
      }
      // 2. GPT-5.6 Family (Strict isolation: sol, terra, luna never cross-match)
      else if (m.includes('gpt-5.6-sol')) {
        matchedEntry = pricingCache.get('gpt-5.6-sol');
      } else if (m.includes('gpt-5.6-terra')) {
        matchedEntry = pricingCache.get('gpt-5.6-terra');
      } else if (m.includes('gpt-5.6-luna')) {
        matchedEntry = pricingCache.get('gpt-5.6-luna');
      }
      // 3. GPT-5.5 Family (Pro before base)
      else if (m.includes('gpt-5.5-pro')) {
        matchedEntry = pricingCache.get('gpt-5.5-pro');
      } else if (m.includes('gpt-5.5')) {
        matchedEntry = pricingCache.get('gpt-5.5');
      }
      // 4. GPT-5.4 Family (Pro/mini/nano before base)
      else if (m.includes('gpt-5.4-pro')) {
        matchedEntry = pricingCache.get('gpt-5.4-pro');
      } else if (m.includes('gpt-5.4-mini')) {
        matchedEntry = pricingCache.get('gpt-5.4-mini');
      } else if (m.includes('gpt-5.4-nano')) {
        matchedEntry = pricingCache.get('gpt-5.4-nano');
      } else if (m.includes('gpt-5.4')) {
        matchedEntry = pricingCache.get('gpt-5.4');
      }
      // 5. GPT-5.2 Family (Pro before base)
      else if (m.includes('gpt-5.2-pro')) {
        matchedEntry = pricingCache.get('gpt-5.2-pro');
      } else if (m.includes('gpt-5.2')) {
        matchedEntry = pricingCache.get('gpt-5.2');
      }
      // 6. GPT-5.1 & GPT-5 Family
      else if (m.includes('gpt-5.1')) {
        matchedEntry = pricingCache.get('gpt-5.1');
      } else if (m.includes('gpt-5-pro')) {
        matchedEntry = pricingCache.get('gpt-5-pro');
      } else if (m.includes('gpt-5-mini')) {
        matchedEntry = pricingCache.get('gpt-5-mini');
      } else if (m.includes('gpt-5-nano')) {
        matchedEntry = pricingCache.get('gpt-5-nano');
      } else if (m.includes('gpt-5')) {
        matchedEntry = pricingCache.get('gpt-5');
      }
      // 7. GPT-4.1 Family
      else if (m.includes('gpt-4.1-mini')) {
        matchedEntry = pricingCache.get('gpt-4.1-mini');
      } else if (m.includes('gpt-4.1-nano')) {
        matchedEntry = pricingCache.get('gpt-4.1-nano');
      } else if (m.includes('gpt-4.1')) {
        matchedEntry = pricingCache.get('gpt-4.1');
      }
      // 8. O-Series Reasoning Models (Specific before generic)
      else if (m.includes('o4-mini')) {
        matchedEntry = pricingCache.get('o4-mini');
      } else if (m.includes('o3-pro')) {
        matchedEntry = pricingCache.get('o3-pro');
      } else if (m.includes('o3-mini')) {
        matchedEntry = pricingCache.get('o3-mini');
      } else if (m === 'o3' || m.startsWith('o3-') || m.includes('/o3')) {
        matchedEntry = pricingCache.get('o3');
      } else if (m.includes('o1-pro')) {
        matchedEntry = pricingCache.get('o1-pro');
      } else if (m === 'o1' || m.startsWith('o1-') || m.includes('/o1')) {
        matchedEntry = pricingCache.get('o1');
      }
      // 9. GPT-4o Family
      else if (m.includes('gpt-4o-2024-05-13')) {
        matchedEntry = pricingCache.get('gpt-4o-2024-05-13');
      } else if (m.includes('gpt-4o-mini')) {
        matchedEntry = pricingCache.get('gpt-4o-mini');
      } else if (m.includes('gpt-4o')) {
        matchedEntry = pricingCache.get('gpt-4o');
      }
      // 10. GPT-4 Legacy / Turbo
      else if (m.includes('gpt-4-turbo') || m.includes('gpt-4-turbo-2024-04-09')) {
        matchedEntry = pricingCache.get('gpt-4-turbo-2024-04-09');
      } else if (m.includes('gpt-4-0613') || m === 'gpt-4') {
        matchedEntry = pricingCache.get('gpt-4-0613');
      }
      // 11. GPT-3.5 Family
      else if (m.includes('gpt-3.5-turbo-0125')) {
        matchedEntry = pricingCache.get('gpt-3.5-turbo-0125');
      } else if (m.includes('gpt-3.5-turbo-1106')) {
        matchedEntry = pricingCache.get('gpt-3.5-turbo-1106');
      } else if (m.includes('gpt-3.5-turbo-instruct')) {
        matchedEntry = pricingCache.get('gpt-3.5-turbo-instruct');
      } else if (m.includes('gpt-3.5-turbo')) {
        matchedEntry = pricingCache.get('gpt-3.5-turbo');
      }
      // 12. Older Base Models
      else if (m.includes('davinci-002')) {
        matchedEntry = pricingCache.get('davinci-002');
      } else if (m.includes('babbage-002')) {
        matchedEntry = pricingCache.get('babbage-002');
      }
    } else if (prov === 'amazon' || prov === 'bedrock') {
      if (m.includes('nova-pro')) {
        matchedEntry = pricingCache.get('us.amazon.nova-pro-v1:0') || pricingCache.get('nova-pro');
      }
    } else if (prov === 'deepseek') {
      if (m.includes('deepseek-v4-pro')) {
        matchedEntry = pricingCache.get('deepseek-v4-pro');
      } else if (m.includes('deepseek-v4-flash') || m.includes('deepseek-chat') || m.includes('deepseek-reasoner')) {
        matchedEntry = pricingCache.get('deepseek-v4-flash');
      }
    } else if (prov === 'zhipu') {
      if (m.includes('glm-5.2') || m.includes('glm')) {
        matchedEntry = pricingCache.get('glm-5.2');
      }
    } else if (prov === 'modal' || prov === 'moonshot') {
      if (m.includes('kimi-k3') || m.includes('kimi-k2.7') || m.includes('kimi-k2.6')) {
        matchedEntry = pricingCache.get('moonshotai/kimi-k3');
      }
    }
  }

  if (matchedEntry) {
    // 1. Check if request was served fast and model supports fast mode (Anthropic Opus models only)
    // Supported models today: claude-opus-5-5, claude-opus-5, claude-opus-4-8
    // Multipliers stack multiplicatively on top of the fast rate: fast-mode rate is new base,
    // prompt-caching multipliers apply on top of THAT
    const isFast = isFastRequested &&
                   matchedEntry.provider === 'anthropic' &&
                   matchedEntry.input_rate_fast_per_1m != null;

    if (isFast) {
      const inRateFast = matchedEntry.input_rate_fast_per_1m;
      const outRateFast = matchedEntry.output_rate_fast_per_1m != null
        ? matchedEntry.output_rate_fast_per_1m
        : matchedEntry.output_rate_per_1m * 2.0;

      // Prompt caching multipliers apply on top of fast mode base rate:
      // Cache read multiplier: Anthropic standard is 0.10x of base input for Opus 5 and Opus 4.8 ($1.00 / 1M),
      // and for Opus 5.5: standard input is $4.00, read is $0.20 (0.05x base input), so fast read is $8.00 * 0.05 = $0.40 / 1M.
      const readMultiplier = (matchedEntry.cache_read_rate_per_1m != null && matchedEntry.input_rate_per_1m > 0)
        ? (matchedEntry.cache_read_rate_per_1m / matchedEntry.input_rate_per_1m)
        : 0.10;
      const readRateFast = inRateFast * readMultiplier;

      // 5m write multiplier: derive dynamically from cache_create_5m_rate_per_1m / input_rate_per_1m (or fallback 1.25)
      const write5mMultiplier = (matchedEntry.cache_create_5m_rate_per_1m != null && matchedEntry.input_rate_per_1m > 0)
        ? (matchedEntry.cache_create_5m_rate_per_1m / matchedEntry.input_rate_per_1m)
        : 1.25;
      const rate5mFast = inRateFast * write5mMultiplier;

      // 1h write multiplier: derive dynamically from cache_create_1h_rate_per_1m / input_rate_per_1m (or fallback 2.0)
      const write1hMultiplier = (matchedEntry.cache_create_1h_rate_per_1m != null && matchedEntry.input_rate_per_1m > 0)
        ? (matchedEntry.cache_create_1h_rate_per_1m / matchedEntry.input_rate_per_1m)
        : 2.0;
      const rate1hFast = inRateFast * write1hMultiplier;

      const effectiveCreateRate1m = is1h ? rate1hFast : rate5mFast;

      return {
        inputRate: inRateFast / 1000000,
        outputRate: outRateFast / 1000000,
        cacheReadRate: readRateFast / 1000000,
        cacheCreateRate: effectiveCreateRate1m / 1000000,
        cacheCreateRate5m: rate5mFast / 1000000,
        cacheCreateRate1h: rate1hFast / 1000000,
        batchInputRate: null, // Fast mode is not supported on Batch API
        batchOutputRate: null,
        isPeak: false,
        isLongContext: false,
        isFast: true,
        isFallbackRate: false
      };
    }

    // Check if request trips the long-context threshold (e.g. >272K input tokens)
    // Full request is repriced at long-context rates per OpenAI documentation citation
    const isLongContext = matchedEntry.long_context_threshold_tokens != null &&
                          effectiveInputTokens > matchedEntry.long_context_threshold_tokens;

    if (isLongContext) {
      const inRateLong = matchedEntry.input_rate_long_per_1m != null
        ? matchedEntry.input_rate_long_per_1m
        : matchedEntry.input_rate_per_1m * 2.0;
      const outRateLong = matchedEntry.output_rate_long_per_1m != null
        ? matchedEntry.output_rate_long_per_1m
        : matchedEntry.output_rate_per_1m * 1.5;
      const readRateLong = matchedEntry.cache_read_rate_long_per_1m != null
        ? matchedEntry.cache_read_rate_long_per_1m
        : matchedEntry.cache_read_rate_per_1m * 2.0;

      const rate5mLong = matchedEntry.cache_create_5m_rate_long_per_1m != null
        ? matchedEntry.cache_create_5m_rate_long_per_1m
        : (matchedEntry.cache_create_rate_long_per_1m != null ? matchedEntry.cache_create_rate_long_per_1m : inRateLong * 1.25);

      const rate1hLong = matchedEntry.cache_create_1h_rate_long_per_1m != null
        ? matchedEntry.cache_create_1h_rate_long_per_1m
        : (matchedEntry.provider === 'anthropic' ? inRateLong * 2.0 : rate5mLong);

      const effectiveCreateRate1m = is1h ? rate1hLong : rate5mLong;

      return {
        inputRate: inRateLong / 1000000,
        outputRate: outRateLong / 1000000,
        cacheReadRate: readRateLong / 1000000,
        cacheCreateRate: effectiveCreateRate1m / 1000000,
        cacheCreateRate5m: rate5mLong / 1000000,
        cacheCreateRate1h: rate1hLong / 1000000,
        batchInputRate: matchedEntry.batch_input_rate_per_1m != null ? (matchedEntry.batch_input_rate_per_1m * 2.0) / 1000000 : null,
        batchOutputRate: matchedEntry.batch_output_rate_per_1m != null ? (matchedEntry.batch_output_rate_per_1m * 1.5) / 1000000 : null,
        isPeak: false,
        isLongContext: true,
        isFast: false,
        isFallbackRate: false
      };
    }

    const rate1h = matchedEntry.cache_create_1h_rate_per_1m != null
      ? matchedEntry.cache_create_1h_rate_per_1m
      : (matchedEntry.provider === 'anthropic' ? matchedEntry.input_rate_per_1m * 2.0 : matchedEntry.cache_create_rate_per_1m);
    const rate5m = matchedEntry.cache_create_5m_rate_per_1m != null
      ? matchedEntry.cache_create_5m_rate_per_1m
      : matchedEntry.cache_create_rate_per_1m;
    const effectiveCreateRate1m = is1h ? rate1h : rate5m;

    // Check if model has dynamic peak pricing (e.g. DeepSeek Beijing time-of-day)
    if (matchedEntry.provider === 'deepseek' && matchedEntry.input_rate_peak != null) {
      const isOffPeak = isDeepSeekOffPeak(effectiveTimestamp);
      if (!isOffPeak) {
        // Peak Time-of-Day Rates
        return {
          inputRate: matchedEntry.input_rate_peak / 1000000,
          outputRate: matchedEntry.output_rate_peak / 1000000,
          cacheReadRate: matchedEntry.cache_read_rate_peak / 1000000,
          cacheCreateRate: matchedEntry.input_rate_peak / 1000000,
          cacheCreateRate5m: matchedEntry.input_rate_peak / 1000000,
          cacheCreateRate1h: matchedEntry.input_rate_peak / 1000000,
          batchInputRate: matchedEntry.batch_input_rate_per_1m != null ? matchedEntry.batch_input_rate_per_1m / 1000000 : null,
          batchOutputRate: matchedEntry.batch_output_rate_per_1m != null ? matchedEntry.batch_output_rate_per_1m / 1000000 : null,
          isPeak: true,
          isLongContext: false,
          isFast: false,
          isFallbackRate: false
        };
      }
    }

    // Standard Flat or Off-Peak Rates
    return {
      inputRate: matchedEntry.input_rate_per_1m / 1000000,
      outputRate: matchedEntry.output_rate_per_1m / 1000000,
      cacheReadRate: matchedEntry.cache_read_rate_per_1m != null ? matchedEntry.cache_read_rate_per_1m / 1000000 : null,
      cacheCreateRate: effectiveCreateRate1m != null ? effectiveCreateRate1m / 1000000 : null,
      cacheCreateRate5m: rate5m != null ? rate5m / 1000000 : null,
      cacheCreateRate1h: rate1h != null ? rate1h / 1000000 : null,
      batchInputRate: matchedEntry.batch_input_rate_per_1m != null ? matchedEntry.batch_input_rate_per_1m / 1000000 : null,
      batchOutputRate: matchedEntry.batch_output_rate_per_1m != null ? matchedEntry.batch_output_rate_per_1m / 1000000 : null,
      isPeak: false,
      isLongContext: false,
      isFast: false,
      isFallbackRate: false
    };
  }

  // Default fallback (conservative GPT-4o tier)
  return {
    inputRate: 2.50 / 1000000,
    outputRate: 10.00 / 1000000,
    cacheReadRate: 1.25 / 1000000,
    cacheCreateRate: (is1h ? 5.00 : 2.50) / 1000000,
    cacheCreateRate5m: 2.50 / 1000000,
    cacheCreateRate1h: 5.00 / 1000000,
    batchInputRate: null,
    batchOutputRate: null,
    isPeak: false,
    isLongContext: false,
    isFast: false,
    isFallbackRate: true
  };
}
