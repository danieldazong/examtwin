// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_init.sql';
import m0001 from './0001_outbox_dedupe.sql';
import m0002 from './0002_current_position.sql';
import m0003 from './0003_attempt_result.sql';
import m0004 from './0004_practice_answers.sql';
import m0005 from './0005_flashcards.sql';
import m0006 from './0006_sync_revisions.sql';
import m0007 from './0007_failed_rounds.sql';
import m0008 from './0008_downloads.sql';
import m0009 from './0009_retention_and_deletion.sql';
import m0010 from './0010_owner_kind.sql';
import m0011 from './0011_owner_project.sql';
import m0012 from './0012_merge_mark.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005,
m0006,
m0007,
m0008,
m0009,
m0010,
m0011,
m0012
    }
  }
  