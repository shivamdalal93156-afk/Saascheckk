/**
 * Prepared Migration Script: OpenAI Complete Catalog & Long-Context Tiers
 * 
 * NOTE: As requested by the user, this script is PREPARED ONLY.
 * It will NOT execute writes against the production database without explicit user approval.
 */

import { query, pool } from '../src/config/db.js';

export const OPENAI_MODELS_DATA = [
  // =========================================================================
  // 1. SPLIT-TIER MODELS (10 models with verified >272K long-context pricing)
  // Short: [input, cached_input, cache_write, output]
  // Long:  [input_long, cached_input_long, cache_write_long, output_long]
  // =========================================================================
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
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: 'Frontier reasoning & multimodal flagship; 1.05M context; full request repriced >272K'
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
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: 'High-capability workhorse; 1.05M context; full request repriced >272K'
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
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: 'Ultra-lightweight fast tier; 1.05M context; full request repriced >272K'
  },
  {
    model: 'gpt-5.6-sol',
    provider: 'openai',
    input_rate_per_1m: 4.0,
    output_rate_per_1m: 20.0,
    cache_read_rate_per_1m: 0.40,
    cache_create_rate_per_1m: 5.0,
    cache_create_5m_rate_per_1m: 5.0,
    cache_create_1h_rate_per_1m: 5.0,
    input_rate_long_per_1m: 8.0,
    output_rate_long_per_1m: 30.0,
    cache_read_rate_long_per_1m: 0.80,
    cache_create_rate_long_per_1m: 10.0,
    cache_create_5m_rate_long_per_1m: 10.0,
    cache_create_1h_rate_long_per_1m: 10.0,
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: 'Promotional pricing at least through Nov 21, 2026; full request repriced >272K'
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
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: 'Balanced reasoning & synthesis model; full request repriced >272K'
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
    cache_create_rate_long_per_1m: 0.50,
    cache_create_5m_rate_long_per_1m: 0.50,
    cache_create_1h_rate_long_per_1m: 0.50,
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: 'Cost-efficient 5.6 generation; full request repriced >272K'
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
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: '1.05M context; full request repriced >272K. Prompt caching: No additional cache-write charge per prompt-caching.md (1.0x input rate).'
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
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: 'High-compute professional tier; full request repriced >272K. Prompt caching: No additional cache-write charge per prompt-caching.md.'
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
    cache_create_rate_long_per_1m: 5.0,
    cache_create_5m_rate_long_per_1m: 5.0,
    cache_create_1h_rate_long_per_1m: 5.0,
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: '1.05M context; full request repriced >272K. Prompt caching: No additional cache-write charge per prompt-caching.md (1.0x input rate).'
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
    cache_create_1h_rate_long_per_1m: 60.0,
    long_context_threshold_tokens: 272000,
    lifecycle_status: 'live',
    lifecycle_notes: '1.05M context; full request repriced >272K. Prompt caching: No additional cache-write charge per prompt-caching.md.'
  },

  // =========================================================================
  // 2. SINGLE-TIER MODELS (28 models without long-context split)
  // =========================================================================
  {
    model: 'gpt-5.4-mini',
    provider: 'openai',
    input_rate_per_1m: 0.75,
    output_rate_per_1m: 4.50,
    cache_read_rate_per_1m: 0.075,
    cache_create_rate_per_1m: 0.75,
    cache_create_5m_rate_per_1m: 0.75,
    cache_create_1h_rate_per_1m: 0.75,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5.4-nano',
    provider: 'openai',
    input_rate_per_1m: 0.20,
    output_rate_per_1m: 1.25,
    cache_read_rate_per_1m: 0.02,
    cache_create_rate_per_1m: 0.20,
    cache_create_5m_rate_per_1m: 0.20,
    cache_create_1h_rate_per_1m: 0.20,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5.2',
    provider: 'openai',
    input_rate_per_1m: 1.75,
    output_rate_per_1m: 14.00,
    cache_read_rate_per_1m: 0.175,
    cache_create_rate_per_1m: 1.75,
    cache_create_5m_rate_per_1m: 1.75,
    cache_create_1h_rate_per_1m: 1.75,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5.2-pro',
    provider: 'openai',
    input_rate_per_1m: 21.0,
    output_rate_per_1m: 168.0,
    cache_read_rate_per_1m: 21.0,
    cache_create_rate_per_1m: 21.0,
    cache_create_5m_rate_per_1m: 21.0,
    cache_create_1h_rate_per_1m: 21.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5.1',
    provider: 'openai',
    input_rate_per_1m: 1.25,
    output_rate_per_1m: 10.0,
    cache_read_rate_per_1m: 0.125,
    cache_create_rate_per_1m: 1.25,
    cache_create_5m_rate_per_1m: 1.25,
    cache_create_1h_rate_per_1m: 1.25,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5',
    provider: 'openai',
    input_rate_per_1m: 1.25,
    output_rate_per_1m: 10.0,
    cache_read_rate_per_1m: 0.125,
    cache_create_rate_per_1m: 1.25,
    cache_create_5m_rate_per_1m: 1.25,
    cache_create_1h_rate_per_1m: 1.25,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5-mini',
    provider: 'openai',
    input_rate_per_1m: 0.25,
    output_rate_per_1m: 2.0,
    cache_read_rate_per_1m: 0.025,
    cache_create_rate_per_1m: 0.25,
    cache_create_5m_rate_per_1m: 0.25,
    cache_create_1h_rate_per_1m: 0.25,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5-nano',
    provider: 'openai',
    input_rate_per_1m: 0.05,
    output_rate_per_1m: 0.40,
    cache_read_rate_per_1m: 0.005,
    cache_create_rate_per_1m: 0.05,
    cache_create_5m_rate_per_1m: 0.05,
    cache_create_1h_rate_per_1m: 0.05,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-5-pro',
    provider: 'openai',
    input_rate_per_1m: 15.0,
    output_rate_per_1m: 120.0,
    cache_read_rate_per_1m: 15.0,
    cache_create_rate_per_1m: 15.0,
    cache_create_5m_rate_per_1m: 15.0,
    cache_create_1h_rate_per_1m: 15.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4.1',
    provider: 'openai',
    input_rate_per_1m: 2.0,
    output_rate_per_1m: 8.0,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 2.0,
    cache_create_5m_rate_per_1m: 2.0,
    cache_create_1h_rate_per_1m: 2.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4.1-mini',
    provider: 'openai',
    input_rate_per_1m: 0.40,
    output_rate_per_1m: 1.60,
    cache_read_rate_per_1m: 0.10,
    cache_create_rate_per_1m: 0.40,
    cache_create_5m_rate_per_1m: 0.40,
    cache_create_1h_rate_per_1m: 0.40,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4.1-nano',
    provider: 'openai',
    input_rate_per_1m: 0.10,
    output_rate_per_1m: 0.40,
    cache_read_rate_per_1m: 0.025,
    cache_create_rate_per_1m: 0.10,
    cache_create_5m_rate_per_1m: 0.10,
    cache_create_1h_rate_per_1m: 0.10,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4o',
    provider: 'openai',
    input_rate_per_1m: 2.50,
    output_rate_per_1m: 10.0,
    cache_read_rate_per_1m: 1.25,
    cache_create_rate_per_1m: 2.50,
    cache_create_5m_rate_per_1m: 2.50,
    cache_create_1h_rate_per_1m: 2.50,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4o-2024-05-13',
    provider: 'openai',
    input_rate_per_1m: 5.0,
    output_rate_per_1m: 15.0,
    cache_read_rate_per_1m: 5.0,
    cache_create_rate_per_1m: 5.0,
    cache_create_5m_rate_per_1m: 5.0,
    cache_create_1h_rate_per_1m: 5.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Original GPT-4o snapshot. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4o-mini',
    provider: 'openai',
    input_rate_per_1m: 0.15,
    output_rate_per_1m: 0.60,
    cache_read_rate_per_1m: 0.075,
    cache_create_rate_per_1m: 0.15,
    cache_create_5m_rate_per_1m: 0.15,
    cache_create_1h_rate_per_1m: 0.15,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'o1',
    provider: 'openai',
    input_rate_per_1m: 15.0,
    output_rate_per_1m: 60.0,
    cache_read_rate_per_1m: 7.50,
    cache_create_rate_per_1m: 15.0,
    cache_create_5m_rate_per_1m: 15.0,
    cache_create_1h_rate_per_1m: 15.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'o1-pro',
    provider: 'openai',
    input_rate_per_1m: 150.0,
    output_rate_per_1m: 600.0,
    cache_read_rate_per_1m: 150.0,
    cache_create_rate_per_1m: 150.0,
    cache_create_5m_rate_per_1m: 150.0,
    cache_create_1h_rate_per_1m: 150.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'o3',
    provider: 'openai',
    input_rate_per_1m: 2.0,
    output_rate_per_1m: 8.0,
    cache_read_rate_per_1m: 0.50, // CORRECTED FROM $1.00
    cache_create_rate_per_1m: 2.0,
    cache_create_5m_rate_per_1m: 2.0,
    cache_create_1h_rate_per_1m: 2.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'CORRECTED: Cached input rate is $0.50/1M. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'o3-pro',
    provider: 'openai',
    input_rate_per_1m: 20.0,
    output_rate_per_1m: 80.0,
    cache_read_rate_per_1m: 20.0,
    cache_create_rate_per_1m: 20.0,
    cache_create_5m_rate_per_1m: 20.0,
    cache_create_1h_rate_per_1m: 20.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'o3-mini',
    provider: 'openai',
    input_rate_per_1m: 1.10,
    output_rate_per_1m: 4.40,
    cache_read_rate_per_1m: 0.55,
    cache_create_rate_per_1m: 1.10,
    cache_create_5m_rate_per_1m: 1.10,
    cache_create_1h_rate_per_1m: 1.10,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'o4-mini',
    provider: 'openai',
    input_rate_per_1m: 1.10,
    output_rate_per_1m: 4.40,
    cache_read_rate_per_1m: 0.275,
    cache_create_rate_per_1m: 1.10,
    cache_create_5m_rate_per_1m: 1.10,
    cache_create_1h_rate_per_1m: 1.10,
    lifecycle_status: 'live',
    lifecycle_notes: 'Single-tier. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4-turbo-2024-04-09',
    provider: 'openai',
    input_rate_per_1m: 10.0,
    output_rate_per_1m: 30.0,
    cache_read_rate_per_1m: 10.0,
    cache_create_rate_per_1m: 10.0,
    cache_create_5m_rate_per_1m: 10.0,
    cache_create_1h_rate_per_1m: 10.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'GPT-4 Turbo with vision. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-4-0613',
    provider: 'openai',
    input_rate_per_1m: 30.0,
    output_rate_per_1m: 60.0,
    cache_read_rate_per_1m: 30.0,
    cache_create_rate_per_1m: 30.0,
    cache_create_5m_rate_per_1m: 30.0,
    cache_create_1h_rate_per_1m: 30.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Legacy snapshot. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-3.5-turbo',
    provider: 'openai',
    input_rate_per_1m: 0.50,
    output_rate_per_1m: 1.50,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 0.50,
    cache_create_5m_rate_per_1m: 0.50,
    cache_create_1h_rate_per_1m: 0.50,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Legacy model. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-3.5-turbo-0125',
    provider: 'openai',
    input_rate_per_1m: 0.50,
    output_rate_per_1m: 1.50,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 0.50,
    cache_create_5m_rate_per_1m: 0.50,
    cache_create_1h_rate_per_1m: 0.50,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Legacy snapshot. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-3.5-turbo-1106',
    provider: 'openai',
    input_rate_per_1m: 1.0,
    output_rate_per_1m: 2.0,
    cache_read_rate_per_1m: 1.0,
    cache_create_rate_per_1m: 1.0,
    cache_create_5m_rate_per_1m: 1.0,
    cache_create_1h_rate_per_1m: 1.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Legacy snapshot. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'gpt-3.5-turbo-instruct',
    provider: 'openai',
    input_rate_per_1m: 1.50,
    output_rate_per_1m: 2.0,
    cache_read_rate_per_1m: 1.50,
    cache_create_rate_per_1m: 1.50,
    cache_create_5m_rate_per_1m: 1.50,
    cache_create_1h_rate_per_1m: 1.50,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Legacy instruct endpoint. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'davinci-002',
    provider: 'openai',
    input_rate_per_1m: 2.0,
    output_rate_per_1m: 2.0,
    cache_read_rate_per_1m: 2.0,
    cache_create_rate_per_1m: 2.0,
    cache_create_5m_rate_per_1m: 2.0,
    cache_create_1h_rate_per_1m: 2.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Legacy base completions model. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  },
  {
    model: 'babbage-002',
    provider: 'openai',
    input_rate_per_1m: 0.40,
    output_rate_per_1m: 0.40,
    cache_read_rate_per_1m: 0.40,
    cache_create_rate_per_1m: 0.40,
    cache_create_5m_rate_per_1m: 0.40,
    cache_create_1h_rate_per_1m: 0.40,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Legacy base completions model. Prompt caching: No additional cache-write charge per prompt-caching.md (billed at standard input rate)'
  }
];

export function generateMigrationSQL() {
  const statements = [];
  statements.push(`-- 1. Apply Schema Changes (if not already applied)`);
  statements.push(`ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS input_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS output_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_read_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_create_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_create_5m_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_create_1h_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS long_context_threshold_tokens INTEGER DEFAULT NULL;
`);

  statements.push(`-- 2. Upsert All OpenAI Models with Exact Rates`);
  for (const item of OPENAI_MODELS_DATA) {
    const sql = `
INSERT INTO public.model_pricing (
  model, provider, input_rate_per_1m, output_rate_per_1m,
  cache_read_rate_per_1m, cache_create_rate_per_1m,
  cache_create_5m_rate_per_1m, cache_create_1h_rate_per_1m,
  input_rate_long_per_1m, output_rate_long_per_1m,
  cache_read_rate_long_per_1m, cache_create_rate_long_per_1m,
  cache_create_5m_rate_long_per_1m, cache_create_1h_rate_long_per_1m,
  long_context_threshold_tokens, lifecycle_status, lifecycle_notes
) VALUES (
  '${item.model}',
  '${item.provider}',
  ${item.input_rate_per_1m},
  ${item.output_rate_per_1m},
  ${item.cache_read_rate_per_1m},
  ${item.cache_create_rate_per_1m},
  ${item.cache_create_5m_rate_per_1m},
  ${item.cache_create_1h_rate_per_1m},
  ${item.input_rate_long_per_1m != null ? item.input_rate_long_per_1m : 'NULL'},
  ${item.output_rate_long_per_1m != null ? item.output_rate_long_per_1m : 'NULL'},
  ${item.cache_read_rate_long_per_1m != null ? item.cache_read_rate_long_per_1m : 'NULL'},
  ${item.cache_create_rate_long_per_1m != null ? item.cache_create_rate_long_per_1m : 'NULL'},
  ${item.cache_create_5m_rate_long_per_1m != null ? item.cache_create_5m_rate_long_per_1m : 'NULL'},
  ${item.cache_create_1h_rate_long_per_1m != null ? item.cache_create_1h_rate_long_per_1m : 'NULL'},
  ${item.long_context_threshold_tokens != null ? item.long_context_threshold_tokens : 'NULL'},
  '${item.lifecycle_status}',
  ${item.lifecycle_notes ? `'${item.lifecycle_notes.replace(/'/g, "''")}'` : 'NULL'}
)
ON CONFLICT (model) DO UPDATE SET
  provider = EXCLUDED.provider,
  input_rate_per_1m = EXCLUDED.input_rate_per_1m,
  output_rate_per_1m = EXCLUDED.output_rate_per_1m,
  cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
  cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
  cache_create_5m_rate_per_1m = EXCLUDED.cache_create_5m_rate_per_1m,
  cache_create_1h_rate_per_1m = EXCLUDED.cache_create_1h_rate_per_1m,
  input_rate_long_per_1m = EXCLUDED.input_rate_long_per_1m,
  output_rate_long_per_1m = EXCLUDED.output_rate_long_per_1m,
  cache_read_rate_long_per_1m = EXCLUDED.cache_read_rate_long_per_1m,
  cache_create_rate_long_per_1m = EXCLUDED.cache_create_rate_long_per_1m,
  cache_create_5m_rate_long_per_1m = EXCLUDED.cache_create_5m_rate_long_per_1m,
  cache_create_1h_rate_long_per_1m = EXCLUDED.cache_create_1h_rate_long_per_1m,
  long_context_threshold_tokens = EXCLUDED.long_context_threshold_tokens,
  lifecycle_status = EXCLUDED.lifecycle_status,
  lifecycle_notes = EXCLUDED.lifecycle_notes;`;
    statements.push(sql);
  }
  return statements.join('\n');
}

/**
 * Execution function - ONLY CALLABLE AFTER EXPLICIT USER APPROVAL.
 */
export async function executeOpenAiMigration() {
  console.log('--- Applying Schema Changes (Migration 067) ---');
  await query(`
    ALTER TABLE public.model_pricing
      ADD COLUMN IF NOT EXISTS input_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS output_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS cache_read_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS cache_create_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS cache_create_5m_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS cache_create_1h_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS long_context_threshold_tokens INTEGER DEFAULT NULL;
  `);

  console.log('--- Executing Upserts for 38 OpenAI Models ---');
  for (const item of OPENAI_MODELS_DATA) {
    const text = `
      INSERT INTO public.model_pricing (
        model, provider, input_rate_per_1m, output_rate_per_1m,
        cache_read_rate_per_1m, cache_create_rate_per_1m,
        cache_create_5m_rate_per_1m, cache_create_1h_rate_per_1m,
        input_rate_long_per_1m, output_rate_long_per_1m,
        cache_read_rate_long_per_1m, cache_create_rate_long_per_1m,
        cache_create_5m_rate_long_per_1m, cache_create_1h_rate_long_per_1m,
        long_context_threshold_tokens, lifecycle_status, lifecycle_notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      ON CONFLICT (model) DO UPDATE SET
        provider = EXCLUDED.provider,
        input_rate_per_1m = EXCLUDED.input_rate_per_1m,
        output_rate_per_1m = EXCLUDED.output_rate_per_1m,
        cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
        cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
        cache_create_5m_rate_per_1m = EXCLUDED.cache_create_5m_rate_per_1m,
        cache_create_1h_rate_per_1m = EXCLUDED.cache_create_1h_rate_per_1m,
        input_rate_long_per_1m = EXCLUDED.input_rate_long_per_1m,
        output_rate_long_per_1m = EXCLUDED.output_rate_long_per_1m,
        cache_read_rate_long_per_1m = EXCLUDED.cache_read_rate_long_per_1m,
        cache_create_rate_long_per_1m = EXCLUDED.cache_create_rate_long_per_1m,
        cache_create_5m_rate_long_per_1m = EXCLUDED.cache_create_5m_rate_long_per_1m,
        cache_create_1h_rate_long_per_1m = EXCLUDED.cache_create_1h_rate_long_per_1m,
        long_context_threshold_tokens = EXCLUDED.long_context_threshold_tokens,
        lifecycle_status = EXCLUDED.lifecycle_status,
        lifecycle_notes = EXCLUDED.lifecycle_notes
      RETURNING model, input_rate_per_1m, output_rate_per_1m, input_rate_long_per_1m, output_rate_long_per_1m, long_context_threshold_tokens;
    `;
    const values = [
      item.model,
      item.provider,
      item.input_rate_per_1m,
      item.output_rate_per_1m,
      item.cache_read_rate_per_1m,
      item.cache_create_rate_per_1m,
      item.cache_create_5m_rate_per_1m,
      item.cache_create_1h_rate_per_1m,
      item.input_rate_long_per_1m ?? null,
      item.output_rate_long_per_1m ?? null,
      item.cache_read_rate_long_per_1m ?? null,
      item.cache_create_rate_long_per_1m ?? null,
      item.cache_create_5m_rate_long_per_1m ?? null,
      item.cache_create_1h_rate_long_per_1m ?? null,
      item.long_context_threshold_tokens ?? null,
      item.lifecycle_status,
      item.lifecycle_notes ?? null
    ];
    await query(text, values);
  }
  console.log('--- Migration Complete: 38 models updated/inserted ---');
}

// CLI execution entrypoint
if (process.argv[1] && process.argv[1].includes('prepare-openai-migration.js')) {
  executeOpenAiMigration()
    .then(() => {
      console.log('Migration finished successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
