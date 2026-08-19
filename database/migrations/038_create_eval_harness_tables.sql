-- Migration: 038_create_eval_harness_tables.sql
-- Description: Create eval_tasks and eval_runs tables for offline Correctness & Regression Eval Harness

CREATE TABLE IF NOT EXISTS public.eval_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    category VARCHAR(50) NOT NULL, -- 'coding', 'debugging', 'database', 'api_integration', 'math', 'reasoning', 'general'
    prompt_sequence JSONB NOT NULL, -- array of turns: [{role: 'user'|'assistant'|'system', content: '...'}]
    expected_turns INT NOT NULL DEFAULT 1,
    success_criteria JSONB NOT NULL, -- {type: 'test_pass'|'diff_match'|'model_graded', ...}
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eval_tasks_category ON public.eval_tasks (category);

CREATE TABLE IF NOT EXISTS public.eval_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    suite_run_id UUID NOT NULL,
    task_id UUID NOT NULL REFERENCES public.eval_tasks(id) ON DELETE CASCADE,
    mode VARCHAR(50) NOT NULL, -- 'baseline' | 'optimized'
    optimization_flags JSONB DEFAULT '{}'::jsonb,
    success BOOLEAN NOT NULL,
    failure_reason TEXT,
    turns INT NOT NULL,
    input_tokens INT DEFAULT 0,
    output_tokens INT DEFAULT 0,
    cache_read_tokens INT DEFAULT 0,
    cache_creation_tokens INT DEFAULT 0,
    cost_usd NUMERIC(12, 6) DEFAULT 0,
    latency_ms INT DEFAULT 0,
    raw_output TEXT,
    grading_details JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eval_runs_suite_run ON public.eval_runs (suite_run_id);
CREATE INDEX IF NOT EXISTS idx_eval_runs_task_id ON public.eval_runs (task_id);
CREATE INDEX IF NOT EXISTS idx_eval_runs_created_at ON public.eval_runs (created_at DESC);
