"""Structural text checks only. Does not parse/compile PostgreSQL or prove RLS."""
from pathlib import Path
import re
sql = Path('supabase/migrations/202612120001_memory_map.sql').read_text()
assert sql.count('$$') % 2 == 0
assert not re.search(r'\b(?:insert\s+into|update|delete\s+from|alter\s+table)\s+storage\.', sql, re.I)
assert 'storage_barrier_reviewed' not in sql
assert 'storage_insert_allowed' not in sql
assert 'mmp_storage_insert on' not in sql
assert "with check (bucket_id not in ('memory-photos','memory-videos'));" in sql
assert "create unique index one_unfinished_operation on memory_map.operations(owner_id)\n  where state in ('uploading','sealed');" in sql
functions = re.findall(r'create function ([\w.]+)\((.*?)\) returns (.*?)\n(.*?)\$\$(.*?)\$\$;', sql, re.S)
assert len(functions) == 20, len(functions)
for name, args, returns, attrs, body in functions:
    assert "set search_path = ''" in attrs, name
    if name in ('public.mmp_claim_upload', 'public.mmp_ack_upload', 'public.mmp_verify_uploads', 'public.mmp_confirm_cleanup', 'public.mmp_service_manifest'):
        assert "coalesce(auth.role(),'')<>'service_role'" in body, name
        assert 'where owner_id=p_owner_id' in body and 'for update' in body, name
        assert 'p_operation_id' in body, name
    if name.startswith('public.'):
        assert 'security definer' in attrs, name
bodies = {f[0]:f[4] for f in functions}
claim = bodies['public.mmp_claim_upload']
assert claim.index("a.upload_state<>'ready'") < claim.index("set upload_state='in_flight'")
assert "state='uploading'" in claim and "a.state<>'staged'" in claim
cleanup = bodies['public.mmp_confirm_cleanup']
assert cleanup.index("a.upload_state='in_flight'") < cleanup.index("set state='purged',charged_bytes=0")
assert "a.state<>'cleanup'" in cleanup and 'MMP_OBJECT_STILL_PRESENT' in cleanup
assert "a.upload_state<>'succeeded'" in bodies['public.mmp_verify_uploads']
assert "op.state in ('committed','committed_pending')" in bodies['public.mmp_finalize']
assert "op.state in ('uploading','sealed')" in bodies['public.mmp_cancel']
assert 'object_id is distinct from a.storage_object_id' in bodies['public.mmp_finalize']
assert sql.count('enable row level security;') == 7
assert 'revoke all on all functions in schema memory_map from public,anon,authenticated,service_role;' in sql
assert "execute format('revoke all on function %s from public,anon,authenticated,service_role'" in sql
service_grant = re.search(r'grant execute on function (.*?) to service_role;', sql, re.S).group(1).split('to authenticated;')[-1]
assert service_grant.count('public.mmp_') == 5, service_grant
assert 'alter default privileges revoke execute on functions from public, anon, authenticated, service_role;' in sql
print(f'PASS: {len(functions)} function definitions, 7 RLS tables, 5 service RPC; structural guards only')
