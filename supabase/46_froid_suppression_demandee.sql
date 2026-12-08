-- 46 · Lot B (évaluations à froid) – vocabulaire de la purge du journal Brevo (08/12/2026)
-- Constat du 29/11/2026 : Brevo répond « supprimé » (204) sans rien supprimer ; le journal reste un mois (règle de conservation du compte).
-- Les traces ne doivent donc plus dire « purge » : la tâche du matin DEMANDE la suppression à Brevo.
-- Seul changement : dans bilans.froid_quotidien, la clé de détail « sans_purge_brevo » devient « sans_demande_brevo ».
-- Le code d'événement « froid_journal_brevo_purge » est gardé (son libellé à l'écran devient « Suppression demandée à Brevo », appli v33).
-- Méthode : relire la définition en base et remplacer un passage exact ; arrêt s'il n'est pas trouvé une seule fois.
do $m$
declare d text; a text := $a$'sans_purge_brevo'$a$; b text := $b$'sans_demande_brevo'$b$; n int;
begin
  d := pg_get_functiondef('bilans.froid_quotidien'::regproc);
  n := (length(d) - length(replace(d, a, ''))) / length(a);
  if n <> 1 then raise exception 'Migration 46 : passage trouvé % fois dans bilans.froid_quotidien', n; end if;
  execute replace(d, a, b);
end $m$;
