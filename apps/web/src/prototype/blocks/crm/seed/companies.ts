// Companies of Tidewater Labs. Synthetic: no name, address or domain here is real.
// id | name | what it is | city | country | industry | employees | status | owner | source |
// days since it was added | days since the last contact (- for never) | days until the next meeting
const ROWS = `
halden|Halden Robotics|Runs three automated warehouses and plans shifts in spreadsheets.|Rotterdam|Netherlands|Warehousing|120|prospect|mara|Leads|24|1|0
northgate|Northgate Freight|Regional haulage with depots in Leeds, Hull and Sheffield.|Leeds|United Kingdom|Freight|340|customer|jonas|Referral|310|3|23
kestrel|Kestrel Payments|Card payments for small shops, with a support team on shifts.|Lisbon|Portugal|Fintech|45|prospect|mara|Outreach|9|0|1
lumen|Lumen & Rye|Bakery chain with 14 shops and one central bakery.|Copenhagen|Denmark|Food|210|prospect|jonas|Website|48|0|2
brightwater|Brightwater Health|Six walk-in clinics on one rota.|Dublin|Ireland|Healthcare|160|customer|priya|Referral|330|8|27
osprey|Osprey Analytics|Data consultancy that works with retailers.|Berlin|Germany|Services|38|prospect|mara|Website|34|15|
marlow|Marlow Studio|Design agency for shops and restaurants.|Bristol|United Kingdom|Services|22|prospect|jonas|Website|96|33|
vintergatan|Vintergatan Logistik|Third-party logistics for furniture makers.|Gothenburg|Sweden|Warehousing|260|prospect|jonas|Leads|31|2|6
ashgrove|Ashgrove Wholesale|Food wholesale to independent grocers.|Leeds|United Kingdom|Food|190|prospect|jonas|Outreach|40|7|
nordhavn|Nordhavn Cold Chain|Cold storage beside the harbour, with a second site opening.|Aarhus|Denmark|Cold storage|85|prospect|mara|Leads|5|-|
fjordline|Fjordline Cold Storage|Cold storage for seafood exporters.|Bergen|Norway|Cold storage|70|customer|jonas|Outreach|380|1|58
brakel|Brakel Distributie|Distribution for building suppliers.|Utrecht|Netherlands|Freight|140|prospect|mara|Leads|12|2|21
veldhoven|Veldhoven Parts|Spare parts, picked and sent the same day.|Eindhoven|Netherlands|Manufacturing|95|prospect|jonas|Leads|18|11|
corvid|Corvid Foods|Chilled food for schools and hospitals.|Manchester|United Kingdom|Food|230|prospect|mara|Leads|4|-|
kettle|Kettle & Crate|Grocery boxes, delivered by bicycle.|Bristol|United Kingdom|Retail|31|prospect|jonas|Leads|6|-|
lindqvist|Lindqvist Freight|Road freight between Sweden and Germany.|Malmö|Sweden|Freight|175|prospect|jonas|Outreach|88|9|
tessel|Tessel Bakeries|Bakeries on the islands and the coast.|Den Helder|Netherlands|Food|64|customer|priya|Event|290|13|40
corran|Corran Marine|Ferry crews and harbour staff.|Oban|United Kingdom|Freight|58|customer|jonas|Referral|285|5|
saltmarsh|Saltmarsh Capital|Invests early in software for small companies.|London|United Kingdom|Services|12|partner|mara|Referral|420|12|34
quillon|Quillon Seed|Seed fund with a taste for dull industries.|Amsterdam|Netherlands|Services|9|partner|mara|Event|400|12|
harbourline|Harbourline Stevedores|Loads and unloads ships around the clock.|Antwerp|Belgium|Freight|410|customer|jonas|Referral|260|4|16
pellworm|Pellworm Dairy|Dairy with two shifts and a night crew.|Husum|Germany|Food|130|customer|priya|Outreach|240|18|
stonecroft|Stonecroft Homes|Care homes that share one pool of staff.|York|United Kingdom|Healthcare|290|customer|priya|Website|225|10|29
amberley|Amberley Pharmacies|Nineteen pharmacies with late opening hours.|Cork|Ireland|Healthcare|150|customer|priya|Referral|200|6|
rivetworks|Rivetworks|Makes brackets for solar panels.|Brno|Czechia|Manufacturing|88|customer|mara|Event|180|21|
almond|Almond Street Hotels|Four small hotels run by one team.|Porto|Portugal|Services|105|customer|jonas|Website|170|14|35
tidemill|Tidemill Laundry|Laundry for hotels and hospitals.|Plymouth|United Kingdom|Services|76|customer|priya|Outreach|150|27|
sorrel|Sorrel Kitchens|Cooks lunch for offices.|Vienna|Austria|Food|92|customer|jonas|Referral|130|9|
greyfriars|Greyfriars Security|Guards for sites and events.|Edinburgh|United Kingdom|Services|320|customer|jonas|Outreach|120|16|
lanternfish|Lanternfish Aquariums|Two public aquariums with seasonal staff.|Valencia|Spain|Retail|54|former|priya|Website|360|75|
copperline|Copperline Couriers|City couriers that moved to another tool.|Prague|Czechia|Freight|66|former|jonas|Outreach|350|92|
hexham|Hexham Joinery|Joinery with a workshop and site crews.|Hexham|United Kingdom|Manufacturing|41|former|mara|Referral|400|110|
wainwright|Wainwright Partners|Advises logistics companies on staffing.|Birmingham|United Kingdom|Services|26|partner|jonas|Event|190|19|22
fernhill|Fernhill Payroll|Payroll for companies with shift workers.|Ghent|Belgium|Fintech|48|partner|priya|Event|160|7|8
oakline|Oakline Systems|Sets up software for warehouses.|Cologne|Germany|Services|34|partner|mara|Referral|140|17|
paysail|Paysail|Pays freelancers on the day they work.|London|United Kingdom|Fintech|52|prospect|mara|Leads|15|6|
rheinhafen|Rheinhafen Logistik|Inland port with its own warehouses.|Duisburg|Germany|Warehousing|380|prospect|jonas|Leads|52|20|
vistula|Vistula Express|Parcels between Warsaw and the coast.|Warsaw|Poland|Freight|205|prospect|jonas|Leads|44|24|
pilotfish|Pilotfish Couriers|Courier start-up with nine vans.|Hamburg|Germany|Freight|18|prospect|mara|Leads|8|-|
larkspur|Larkspur Garden Centres|Garden centres with weekend staff.|Norwich|United Kingdom|Retail|140|prospect|jonas|Website|37|12|13
monteiro|Monteiro Azeites|Presses and bottles olive oil.|Évora|Portugal|Food|47|prospect|mara|Event|61|29|
vesterbro|Vesterbro Brewing|Brewery with a taproom and a van fleet.|Copenhagen|Denmark|Food|36|prospect|jonas|Website|22|5|
cinderford|Cinderford Tiles|Tiles, cut to order.|Gloucester|United Kingdom|Manufacturing|73|prospect|jonas|Import|75|41|
halcyon|Halcyon Dental|Dental practices in the suburbs.|Dublin|Ireland|Healthcare|82|prospect|priya|Website|29|8|9
oosterpark|Oosterpark Fietsen|Bicycle repair for company fleets.|Amsterdam|Netherlands|Retail|29|prospect|mara|Referral|19|4|
torvald|Torvald Timber|Sawmill with two shifts.|Trondheim|Norway|Manufacturing|115|prospect|jonas|Import|75|-|
meridian|Meridian Cleaning|Cleans offices after hours.|Madrid|Spain|Services|420|prospect|mara|Outreach|26|3|5
bramble|Bramble Nurseries|Eleven nurseries with strict ratios.|Oxford|United Kingdom|Healthcare|165|prospect|priya|Website|17|2|14
kingfisher|Kingfisher Coaches|Coaches for schools and tours.|Lincoln|United Kingdom|Freight|94|prospect|jonas|Import|75|50|
solvang|Solvang Fisk|Fish market and export.|Stavanger|Norway|Food|61|prospect|jonas|Outreach|33|17|
altmark|Altmark Druck|Printers of packaging.|Magdeburg|Germany|Manufacturing|108|prospect|mara|Import|75|-|
juniper|Juniper Lane Hotels|Country hotels with a shared kitchen team.|Galway|Ireland|Services|118|prospect|priya|Event|58|26|
tarn|Tarn Outdoor|Climbing halls and a web shop.|Innsbruck|Austria|Retail|67|prospect|mara|Website|14|5|
westerly|Westerly Ambulance|Patient transport, day and night.|Exeter|United Kingdom|Healthcare|240|prospect|jonas|Referral|45|10|20
marisol|Marisol Limpieza|Cleaning for holiday homes.|Málaga|Spain|Services|87|prospect|mara|Import|75|38|
dunmore|Dunmore Quarries|Stone and gravel from three quarries.|Kilkenny|Ireland|Manufacturing|134|prospect|jonas|Import|75|-|
ovesen|Ovesen Tea|Tea rooms and a packing line.|Odense|Denmark|Food|33|prospect|priya|Website|11|9|
hollin|Hollin Bridge Vets|Vets with an emergency rota.|Kendal|United Kingdom|Healthcare|49|prospect|priya|Website|7|3|6
castellan|Castellan Events|Crews for stages and fairs.|Barcelona|Spain|Services|72|prospect|jonas|Event|39|22|
norrsken|Norrsken Glas|Glassworks with a furnace that never stops.|Växjö|Sweden|Manufacturing|59|prospect|jonas|Outreach|28|14|
`;

export type CompanySeed = {
  id: string;
  name: string;
  about: string;
  city: string;
  country: string;
  industry: string;
  employees: number;
  status: string;
  owner: string;
  source: string;
  added: number;
  last: number | undefined;
  next: number | undefined;
  domain: string;
};

/** Domains that contacts elsewhere in the prototype already use. */
const DOMAINS: Record<string, string> = {
  halden: "halden-robotics",
  lumen: "lumenrye",
};

export const COMPANIES: CompanySeed[] = ROWS.trim()
  .split("\n")
  .map((row) => {
    const [
      id = "",
      name = "",
      about = "",
      city = "",
      country = "",
      industry = "",
      employees = "",
      status = "",
      owner = "",
      source = "",
      added = "",
      last = "",
      next = "",
    ] = row.split("|");
    return {
      id,
      name,
      about,
      city,
      country,
      industry,
      employees: Number(employees),
      status,
      owner,
      source,
      added: Number(added),
      last: last === "-" || last === "" ? undefined : Number(last),
      next: next === "" ? undefined : Number(next),
      domain: `${DOMAINS[id] ?? id}.example`,
    };
  });
