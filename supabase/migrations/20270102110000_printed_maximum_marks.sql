-- The maximum marks printed on each Maths paper (Vishal's pick 12, 2 January 2027).
-- bank_papers.marks is every question's marks added up, and is often more than the paper is out of ("answer any four of
-- seven" prints all seven). This adds the printed figure in a column of its own, beside the sum and never over it.
-- 422 of the 618 live Maths papers: each figure was read from the scan that holds the paper's own questions, and its
-- printed label was looked at by eye. The rest print none, have no scan here, or were not certain, and stay empty.
-- No question, no sum and no frozen Maths desk copy is touched. Adding the column does not change a paper's version.
-- To undo: alter table public.bank_papers drop column printed_max_marks;
begin;
set local lock_timeout = '5s';

create temp table marks_before on commit drop as
  select id, marks, version, md5((to_jsonb(p) - 'printed_max_marks')::text) as row_was from public.bank_papers p;

alter table public.bank_papers add column if not exists printed_max_marks smallint
  check (printed_max_marks between 1 and 300);
comment on column public.bank_papers.printed_max_marks is
  'The maximum marks printed on the paper, read from its scan. Null: none printed, or not certain. marks is the sum of every question.';

update public.bank_papers p set printed_max_marks = r.value::smallint
from jsonb_each_text('{"008922":80,"0112f0":80,"01f687":40,"026b8b":80,"03c394":80,"0622b3":80,"063ce1":80,"0644aa":80,"07b0be":80,"07ea14":80,"07eae7":80,"08355b":100,"089004":40,"09a67e":80,"09bb49":100,"09be77":80,"0a13e0":80,"0a75ef":80,"0b1644":80,"0c5e4a":80,"0c79cb":80,"0c9771":80,"0dd0d5":80,"0e91e9":80,"10e246":80,"11363c":80,"11387e":80,"11a9e2":80,"129a20":80,"138d4b":80,"1440ac":80,"158432":100,"1587ed":80,"165431":80,"180d2c":80,"181264":80,"182644":80,"19dfa3":100,"1ad7df":80,"1b4868":80,"1be7d6":100,"1c361a":80,"1d6ab8":100,"1f44c5":80,"20a710":80,"21b325":40,"22c5bb":80,"23218c":100,"236e62":80,"23dbf0":80,"245fbb":80,"24cd75":80,"25e6f1":80,"272ab8":40,"2769b9":80,"276cf3":80,"278dfa":100,"27d1a7":90,"2914e8":80,"2a2393":80,"2a358e":80,"2ab95b":80,"2acbac":80,"2af988":80,"2b4ff0":80,"2d26c7":40,"2dac75":40,"2dddf1":80,"2e3c1e":80,"2f06ec":80,"307980":25,"30fb3d":45,"3202d9":80,"324e9b":80,"336043":100,"33d6f0":80,"361e3b":20,"37f9b7":80,"3a7e1c":80,"3ab88b":100,"3bdd27":80,"3c1a68":80,"3c2b77":40,"3c6acc":80,"3cb594":80,"3cc15f":100,"3e509f":80,"3e5349":80,"3ec090":80,"3edbf3":100,"3f323b":80,"405263":80,"407e61":80,"417b04":80,"426ab6":80,"42e281":80,"434ef0":40,"441883":100,"445666":80,"44d274":80,"450ac1":80,"453a9d":80,"46a02f":50,"471e2c":40,"4771f0":80,"486d39":80,"48d218":80,"48fed3":80,"4a0faf":80,"4a4144":80,"4a4ae9":80,"4a59cb":20,"4a7cb1":80,"4c6b24":80,"4e563d":80,"4e937b":80,"4ecffb":80,"4f388d":80,"517355":80,"517463":80,"531696":80,"53932b":80,"54d4a8":80,"551778":80,"559152":80,"55c388":80,"564e64":80,"56c2e1":100,"577a37":80,"57eb7f":80,"5bcd38":80,"5c5012":80,"5c87d6":80,"5d4f6d":80,"5d726a":80,"5e2296":80,"5e3682":30,"5e659d":80,"5e83d7":40,"5e89f1":80,"605b6d":80,"6077cb":20,"60cf47":40,"60e517":80,"617255":80,"636c89":80,"63a77f":80,"63f103":80,"6467ef":80,"64765f":80,"64d317":80,"660c0f":80,"665d41":80,"6698c9":80,"6710aa":80,"6729aa":80,"673ee3":80,"67cee3":80,"687d45":80,"69fe21":80,"6a9746":80,"6ac7ab":40,"6bd67a":80,"6c8092":100,"6cadb8":40,"6cfa39":40,"6da06e":80,"6dc917":80,"70860d":80,"728eae":80,"739266":40,"739deb":80,"7416af":80,"742c45":80,"7436f1":35,"7444e2":80,"74c327":80,"752e56":80,"75321c":80,"762608":90,"76361c":80,"7662e6":80,"76a1a1":80,"76e726":80,"772986":35,"7806cc":30,"78f580":80,"7986c3":80,"7a3130":80,"7c0768":80,"7cf944":40,"7d00e8":40,"7d359e":80,"7d7bee":80,"7f258d":100,"80023e":100,"803c6e":80,"8072a3":80,"808415":30,"80a02c":80,"81530d":40,"816210":100,"818434":80,"82389d":80,"826f8c":80,"830ebd":80,"834aca":80,"835bba":10,"83d04d":100,"84110a":80,"858c11":80,"85f3a4":80,"860764":80,"8730f8":40,"876e1d":80,"879419":20,"87ae07":80,"884560":40,"8850b2":80,"8b6e84":80,"8bf56b":80,"8c60da":80,"8c85ee":80,"8ca4cf":80,"8d981c":80,"8e3ac0":80,"8ef68b":80,"8f2e73":80,"8fb800":80,"8ffa45":80,"91b854":100,"93540c":80,"94a98d":80,"975fde":30,"98852b":80,"98951c":40,"98a1bc":80,"993dd9":50,"9985ff":80,"99a35e":80,"99affb":80,"99d6ab":80,"99f766":100,"9b0f04":80,"9b6d6d":40,"9ca625":100,"9d3c19":80,"9de7ae":80,"9e2786":20,"9f0edb":80,"9f121a":100,"a0a5d3":80,"a14175":80,"a14c4e":80,"a19836":100,"a1a903":30,"a1d3e5":80,"a1f771":80,"a272e7":80,"a441b7":80,"a455c9":80,"a53e09":80,"a73119":80,"a75653":30,"a7bada":80,"a8b592":100,"a9a206":80,"a9e88f":80,"aa5296":80,"aae63d":80,"ab727f":80,"ad2ac4":80,"ad7d57":40,"adba9f":80,"af301f":80,"af70fb":80,"af82a6":80,"aff8a0":80,"b00c17":80,"b09a8a":80,"b0a2a8":80,"b1661e":80,"b16fd1":80,"b1e3ac":80,"b2403e":80,"b28bba":80,"b2e3bc":90,"b2f968":80,"b36ed9":80,"b389d7":80,"b392ed":80,"b4312b":80,"b4ba30":80,"b543ff":80,"b56401":80,"b59294":30,"b5bc1d":20,"b70cf3":80,"b70f95":100,"b85252":80,"b95199":40,"b9f2c9":80,"bb4e80":80,"bb9abe":80,"bcaeaa":90,"bcd114":80,"bd500d":80,"bdb0ef":80,"bdb81a":80,"bdf81d":80,"bf6b25":40,"bf8d7f":80,"c0325a":80,"c07ec7":80,"c133fe":80,"c13c53":80,"c18170":80,"c1edcb":80,"c2e512":80,"c304ed":80,"c3136f":80,"c473e9":80,"c489b7":80,"c5c592":80,"c60a9d":80,"c619ef":80,"c628be":80,"c6cce0":80,"c87bf5":100,"c95c9f":80,"c96f2b":80,"ca0673":20,"caf50f":80,"cb58cd":40,"cb7c7f":80,"cb7ecd":80,"cb9f45":80,"cc1229":100,"ccd1c3":80,"ccfe7d":80,"cd40b1":80,"cd44d5":80,"cd554d":80,"ce7e69":100,"ceb5ac":80,"cf0201":80,"cf3bf7":80,"cf63e8":80,"cfcf9d":80,"d3aa2c":100,"d3ed6d":80,"d5a070":80,"d5bc0a":80,"d76e22":100,"d8c204":80,"d9f288":90,"da958f":80,"dac9cc":80,"dae4bd":80,"db1b34":80,"dbf6bf":80,"dcc0b8":40,"ddb4d6":80,"de4507":80,"df6492":100,"df7d9b":80,"e02b45":80,"e0a4b7":80,"e0c51d":40,"e1adfa":80,"e1e5c0":80,"e22ad7":80,"e2b6ca":80,"e347e4":100,"e56d0c":40,"e5bb56":80,"e61a0a":80,"e62428":90,"e833a3":40,"e84a76":40,"e8d46d":25,"e9105b":80,"e99799":80,"ea96a9":100,"eb0d49":100,"eb128c":80,"ebe936":80,"ed3b0f":80,"ed3bab":40,"ed8de4":80,"ed92de":80,"ef2749":80,"ef86c1":40,"f0f7da":80,"f12cc9":50,"f1ee42":80,"f277e3":80,"f29aae":80,"f32e54":90,"f436ce":100,"f45b0f":80,"f4b9ac":80,"f4dc9d":80,"f6fa1d":80,"f7562d":80,"f7904a":100,"f7b449":80,"f84ecb":100,"f87bc6":80,"f8dd74":80,"f8fe07":80,"f94ff6":80,"f95af9":80,"fa8623":80,"faf3bf":80,"fb0d8e":100,"fb9c1a":80,"fc4d87":80,"fe0316":80,"fedd3e":80,"ff1323":80,"ffe672":80}'::jsonb) r
where p.id = r.key and p.is_published and p.printed_max_marks is null;

do $$
begin
  if exists (select 1 from public.bank_papers p full join marks_before b on b.id = p.id
             where b.row_was is distinct from md5((to_jsonb(p) - 'printed_max_marks')::text)) then
    raise exception 'Stopped: something other than the new column would change. Nothing was changed.';
  end if;
  if (select count(*) from public.bank_papers where printed_max_marks is not null) < 410 then
    raise exception 'Stopped: fewer papers than expected got a maximum. Nothing was changed.';
  end if;
  if not has_column_privilege('anon', 'public.bank_papers', 'printed_max_marks', 'select')
     or has_column_privilege('anon', 'public.bank_papers', 'printed_max_marks', 'update')
     or has_column_privilege('authenticated', 'public.bank_papers', 'printed_max_marks', 'update') then
    raise exception 'Stopped: visitors must be able to read the new column and never write it. Nothing was changed.';
  end if;
end $$;
commit;

select 'papers with a printed maximum' as what, count(*)::text as found, 'ok: about 422' as expected from public.bank_papers where printed_max_marks is not null
union all select 'of those, papers that are not Maths', count(*)::text, 'ok: 0' from public.bank_papers where printed_max_marks is not null and subject not ilike '%math%'
union all select 'papers whose questions add up to more than the printed maximum', count(*)::text, 'for information' from public.bank_papers where marks > printed_max_marks;
