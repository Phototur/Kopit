-- Carry an overdraft into the next allowance, without repaying it from income.
-- Only replace exact private function fragments; do not rewrite accounts or expose any RPC.
begin;
do $migration$
declare patch record; definition text; occurrences integer;
begin
 for patch in select * from (values
  ('kopit_v2.apply(jsonb,text,jsonb,date)', $old$  transfer:=least(f,greatest(0,-bal));bal:=bal+transfer;f:=f-transfer;
  transfer:=least(f,greatest(0,b-bal-kopit_v2.spent(s)));bal:=bal+transfer;f:=f-transfer;$old$, $new$  -- Income funds the next month; the current balance is not replenished.$new$),
  ('kopit_v2.apply(jsonb,text,jsonb,date)', $old$if res<b+greatest(0,-bal) or bal+kopit_v2.spent(s)<b then$old$, $new$if res<b then$new$),
  ('kopit_v2.month_preview(jsonb)', $old$ r:=least(res,greatest(0,b-bal));res:=res-r;bal:=bal+r;n:=least(f,greatest(0,b-bal));f:=f-n;bal:=bal+n;$old$, $new$ r:=least(res,greatest(0,b-greatest(0,bal)));res:=res-r;bal:=bal+r;$new$)
 ) as p(signature,old_rule,new_rule) loop
  definition:=pg_get_functiondef(patch.signature::regprocedure);
  if position(patch.new_rule in definition)>0 and position(patch.old_rule in definition)=0 then continue; end if;
  occurrences:=(length(definition)-length(replace(definition,patch.old_rule,'')))/length(patch.old_rule);
  if occurrences<>1 then raise exception 'DEFICIT_RULE_REQUIRES_REVIEW: %',patch.signature; end if;
  execute replace(definition,patch.old_rule,patch.new_rule);
 end loop;
end $migration$;
commit;
