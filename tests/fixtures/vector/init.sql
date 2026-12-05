-- Copyright 2026 eiji ikemura
-- SPDX-License-Identifier: Apache-2.0
CREATE EXTENSION vector;
CREATE SCHEMA test AUTHORIZATION test;
ALTER ROLE test SET search_path TO test, public;
