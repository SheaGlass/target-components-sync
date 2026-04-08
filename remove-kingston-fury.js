const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = 'https://lqnfdfsdlxmiakavlksc.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxxbmZkZnNkbHhtaWFrYXZsa3NjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1NTA4MTA5MCwiZXhwIjoyMDcwNjU3MDkwfQ.BEe0SMdNAftiUdALVzgg4vSi9u_UscWO9oUq395y3kU';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

async function run() {
  console.log('Searching for Kingston FURY Beast product...');

  const { data: products, error } = await supabase
    .from('new_products')
    .select('id, name, description');

  if (error) { console.error('Error fetching products:', error.message); return; }

  const matches = products.filter(p =>
    /KF436C18BB2AK2/i.test(p.name || '') ||
    /Kingston FURY Beast/i.test(p.name || '') ||
    /KF436C18BB2AK2/i.test(p.description || '')
  );

  if (matches.length === 0) {
    console.log('No matching products found — nothing to do.');
    return;
  }

  console.log(`Found ${matches.length} product(s) to remove:`);
  matches.forEach(p => console.log(`  - [${p.id}] ${p.name}`));

  const ids = matches.map(p => p.id);

  // Delete variants first (foreign key constraint)
  const { error: variantError } = await supabase
    .from('product_variants')
    .delete()
    .in('product_id', ids);

  if (variantError) { console.error('Error deleting variants:', variantError.message); return; }

  // Delete products
  const { error: deleteError } = await supabase
    .from('new_products')
    .delete()
    .in('id', ids);

  if (deleteError) { console.error('Error deleting products:', deleteError.message); return; }

  console.log(`Done — deleted ${matches.length} product(s) and their variants.`);
}

run();
