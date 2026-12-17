# Auth Coverage Report

Generated from a static scan of Soroban contract `pub fn` functions.

Legend: ✅ Protected (require_auth/admin/allowlist+auth), ⚠️ Partial (allowlist without explicit auth), ❌ Missing (storage-mutating without auth).

| Contract | Function | Auth Type | Mutates Storage | Status | Location |
|---|---|---|---:|---|---|
| agent_governance | initialize | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:233` |
| agent_governance | get_admin | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:248` |
| agent_governance | set_admin | require_auth+admin_check | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:258` |
| agent_governance | pause | admin_check | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:270` |
| agent_governance | unpause | admin_check | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:279` |
| agent_governance | is_paused | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:288` |
| agent_governance | set_param_registry | admin_check | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:297` |
| agent_governance | get_param_registry | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:307` |
| agent_governance | set_agent_registry | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:312` |
| agent_governance | add_admins_to_set | admin_check | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:330` |
| agent_governance | get_admin_set | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:360` |
| agent_governance | propose_add_admin | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:365` |
| agent_governance | propose_remove_admin | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:423` |
| agent_governance | approve_admin_change | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:490` |
| agent_governance | get_admin_proposal | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:605` |
| agent_governance | register_agent | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:620` |
| agent_governance | update_agent | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:675` |
| agent_governance | remove_agent | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:727` |
| agent_governance | create_proposal | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:766` |
| agent_governance | vote_on_proposal | require_auth | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:890` |
| agent_governance | queue_proposal | permissionless | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:966` |
| agent_governance | execute_proposal | permissionless | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:1053` |
| agent_governance | cancel_proposal | admin_check | yes | ✅ Protected | `contracts/agent_governance/src/lib.rs:1172` |
| agent_governance | get_proposal | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:1204` |
| agent_governance | get_vote | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:1209` |
| agent_governance | get_agent | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:1216` |
| agent_governance | get_total_voting_power | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:1221` |
| agent_governance | get_proposal_count | n/a (read-only) | no | ✅ Protected | `contracts/agent_governance/src/lib.rs:1226` |
| agent_marketplace | stroops_to_units | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:111` |
| agent_marketplace | initialize | require_auth | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:152` |
| agent_marketplace | set_admin | require_auth+admin_check | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:167` |
| agent_marketplace | get_admin | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:184` |
| agent_marketplace | pause | admin_check | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:189` |
| agent_marketplace | queue_action | admin_check | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:201` |
| agent_marketplace | execute_action | admin_check | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:223` |
| agent_marketplace | cancel_action | admin_check | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:261` |
| agent_marketplace | get_payment_asset | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:274` |
| agent_marketplace | get_asset_decimals | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:279` |
| agent_marketplace | is_paused | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:284` |
| agent_marketplace | estimate_gas | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:293` |
| agent_marketplace | estimate | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:298` |
| agent_marketplace | list_service | require_auth | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:310` |
| agent_marketplace | search_services | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:397` |
| agent_marketplace | book_agent | require_auth | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:435` |
| agent_marketplace | complete_booking | require_auth | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:506` |
| agent_marketplace | cancel_booking | require_auth | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:555` |
| agent_marketplace | rate_booking | require_auth | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:596` |
| agent_marketplace | get_listing | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:651` |
| agent_marketplace | get_booking | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:658` |
| agent_marketplace | get_agent_rating | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:665` |
| agent_marketplace | update_listing_price | require_auth | yes | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:678` |
| agent_marketplace | get_price_history | n/a (read-only) | no | ✅ Protected | `contracts/agent_marketplace/src/lib.rs:739` |
| dispute_resolution | initialize | require_auth | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:259` |
| dispute_resolution | set_admin | require_auth+admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:274` |
| dispute_resolution | get_admin | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:291` |
| dispute_resolution | pause | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:296` |
| dispute_resolution | unpause | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:304` |
| dispute_resolution | is_paused | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:312` |
| dispute_resolution | set_voters | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:321` |
| dispute_resolution | set_reputation | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:344` |
| dispute_resolution | set_agent_bond | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:364` |
| dispute_resolution | set_agent_registry | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:378` |
| dispute_resolution | set_arbiter_pool | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:389` |
| dispute_resolution | get_arbiter_pool | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:414` |
| dispute_resolution | set_agent_registry_id | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:419` |
| dispute_resolution | set_task_escrow | admin_check | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:435` |
| dispute_resolution | file_dispute | require_auth | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:457` |
| dispute_resolution | submit_evidence | require_auth | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:547` |
| dispute_resolution | vote | require_auth | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:604` |
| dispute_resolution | vote_as_arbiter | require_auth | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:661` |
| dispute_resolution | resolve | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:752` |
| dispute_resolution | appeal_dispute | require_auth | yes | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:838` |
| dispute_resolution | finalize_dispute | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:894` |
| dispute_resolution | get_dispute | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:915` |
| dispute_resolution | get_evidence_count | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:921` |
| dispute_resolution | estimate_gas | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:930` |
| dispute_resolution | get_evidence | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:934` |
| dispute_resolution | get_vote | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:940` |
| dispute_resolution | get_reputation | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:946` |
| dispute_resolution | get_agent_bond | n/a (read-only) | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:953` |
| dispute_resolution | slash_bond | admin_check | no | ✅ Protected | `contracts/dispute_resolution/src/lib.rs:971` |
| error-registry | initialize | require_auth | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:84` |
| error-registry | get_admin | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:100` |
| error-registry | admin | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:104` |
| error-registry | pause | admin_check | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:108` |
| error-registry | unpause | admin_check | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:116` |
| error-registry | is_paused | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:124` |
| error-registry | contract_version | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:132` |
| error-registry | upgrade | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:140` |
| error-registry | pre_upgrade_hook | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:145` |
| error-registry | post_upgrade_hook | admin_check | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:163` |
| error-registry | upgrade_contract | admin_check | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:183` |
| error-registry | emergency_rollback | admin_check | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:230` |
| error-registry | estimate_migration_gas | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:272` |
| error-registry | submit_error | permissionless | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:276` |
| error-registry | get_error | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:347` |
| error-registry | get_errors_by_code | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:361` |
| error-registry | count_active_by_code | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:376` |
| error-registry | get_errors_by_agent | n/a (read-only) | no | ✅ Protected | `contracts/error-registry/src/lib.rs:381` |
| error-registry | get_error_stats | permissionless | no | ✅ Protected | `contracts/error-registry/src/lib.rs:401` |
| error-registry | cleanup_expired_errors | permissionless | yes | ✅ Protected | `contracts/error-registry/src/lib.rs:423` |
| oracle_manager | initialize | require_auth | yes | ✅ Protected | `contracts/oracle_manager/src/lib.rs:221` |
| oracle_manager | set_admin | require_auth | yes | ✅ Protected | `contracts/oracle_manager/src/lib.rs:237` |
| oracle_manager | pause | admin_check | yes | ✅ Protected | `contracts/oracle_manager/src/lib.rs:255` |
| oracle_manager | unpause | admin_check | yes | ✅ Protected | `contracts/oracle_manager/src/lib.rs:264` |
| oracle_manager | is_paused | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:273` |
| oracle_manager | set_oracle | admin_check | yes | ✅ Protected | `contracts/oracle_manager/src/lib.rs:283` |
| oracle_manager | set_fallback_price | admin_check | yes | ✅ Protected | `contracts/oracle_manager/src/lib.rs:311` |
| oracle_manager | register_oracle | admin_check | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:340` |
| oracle_manager | remove_oracle | admin_check | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:365` |
| oracle_manager | update_price | require_auth | yes | ✅ Protected | `contracts/oracle_manager/src/lib.rs:388` |
| oracle_manager | is_authorized_oracle | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:426` |
| oracle_manager | get_authorized_oracles | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:431` |
| oracle_manager | get_reported_price | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:436` |
| oracle_manager | resolve_price | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:452` |
| oracle_manager | get_oracle | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:516` |
| oracle_manager | get_fallback_price | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:521` |
| oracle_manager | get_admin | n/a (read-only) | no | ✅ Protected | `contracts/oracle_manager/src/lib.rs:526` |
| price_oracle | initialize | require_auth | yes | ✅ Protected | `contracts/price_oracle/src/lib.rs:110` |
| price_oracle | set_admin | require_auth | yes | ✅ Protected | `contracts/price_oracle/src/lib.rs:129` |
| price_oracle | pause | admin_check | yes | ✅ Protected | `contracts/price_oracle/src/lib.rs:147` |
| price_oracle | unpause | admin_check | yes | ✅ Protected | `contracts/price_oracle/src/lib.rs:156` |
| price_oracle | is_paused | n/a (read-only) | no | ✅ Protected | `contracts/price_oracle/src/lib.rs:165` |
| price_oracle | submit_price | admin_check | yes | ✅ Protected | `contracts/price_oracle/src/lib.rs:183` |
| price_oracle | set_max_price_age | admin_check | yes | ✅ Protected | `contracts/price_oracle/src/lib.rs:222` |
| price_oracle | get_price | n/a (read-only) | no | ✅ Protected | `contracts/price_oracle/src/lib.rs:253` |
| price_oracle | get_max_age | n/a (read-only) | no | ✅ Protected | `contracts/price_oracle/src/lib.rs:276` |
| price_oracle | get_admin | n/a (read-only) | no | ✅ Protected | `contracts/price_oracle/src/lib.rs:282` |
| upgrade-manager | initialize | require_auth | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:472` |
| upgrade-manager | set_admin | admin_check | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:524` |
| upgrade-manager | get_admin | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:541` |
| upgrade-manager | set_multisig_config | admin_check | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:548` |
| upgrade-manager | get_multisig_config | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:586` |
| upgrade-manager | pause | admin_check | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:591` |
| upgrade-manager | unpause | admin_check | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:600` |
| upgrade-manager | is_paused | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:609` |
| upgrade-manager | get_current_version | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:617` |
| upgrade-manager | get_version | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:622` |
| upgrade-manager | propose_upgrade | admin_check | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:631` |
| upgrade-manager | approve_upgrade | admin_check | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:728` |
| upgrade-manager | validate_proposal | admin_check | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:779` |
| upgrade-manager | execute_upgrade | admin_check | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:820` |
| upgrade-manager | rollback_upgrade | admin_check | yes | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:930` |
| upgrade-manager | get_proposal | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:995` |
| upgrade-manager | get_rollback_info | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:1005` |
| upgrade-manager | can_rollback | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:1012` |
| upgrade-manager | sweep_expired_proposals | admin_check | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:1029` |
| upgrade-manager | estimate_migration_gas | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:1061` |
| upgrade-manager | next_proposal_id | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:1066` |
| upgrade-manager | get_version_history | n/a (read-only) | no | ✅ Protected | `contracts/upgrade-manager/src/lib.rs:1071` |

## Summary

- Total functions scanned: 150
- Protected: 150
- Partial: 0
- Missing (storage-mutating): 0

