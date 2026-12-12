-- Migration: Ensure the remarks table can store psychomotor skill ratings
-- Run this in your Supabase SQL Editor at: https://supabase.com/dashboard → SQL Editor

ALTER TABLE remarks ADD COLUMN IF NOT EXISTS psychomotor JSONB DEFAULT '{}'::jsonb;
