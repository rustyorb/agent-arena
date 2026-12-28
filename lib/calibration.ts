// For finding out how alike an embedding model finds rewordings, compared with
// other things said on the same topic. Each line: a claim, the same claim in
// other words, a different claim on that topic, and that one in other words.
// After changing these, empty the Embedder table.
export const SAME_TOPIC: Array<[claim: string, again: string, other: string, otherAgain: string]> = [
  ["Public libraries should stay open until midnight.", "Libraries for the public ought not to close before twelve at night.", "Most library budgets now go to digital subscriptions.", "Digital subscriptions take up the bulk of what libraries can spend."],
  ["Working from home cuts the time people lose to commuting.", "People waste fewer hours travelling when their office is their house.", "New staff learn faster when they sit next to colleagues.", "Recruits pick things up sooner if experienced coworkers are beside them."],
  ["Homework teaches children to plan their own time.", "By doing schoolwork at home, kids learn to manage their schedule.", "Poorer families rarely have a quiet room for study.", "A calm place to learn is seldom available in low-income homes."],
  ["Electric cars are cheaper to run than petrol ones.", "Driving on electricity costs less than driving on gasoline.", "Mining lithium uses enormous amounts of water.", "Huge quantities of water go into extracting lithium."],
  ["Zoos keep endangered species from dying out.", "Animals at risk of extinction survive thanks to zoos.", "Large animals pace up and down when their cage is small.", "Big creatures in cramped enclosures walk back and forth endlessly."],
  ["Chess rewards patience more than raw talent.", "In chess, being patient gets you further than being gifted.", "Computers have beaten every world champion since the nineties.", "For decades no human title holder has been able to win against a machine."],
  ["Fresh pasta cooks in about three minutes.", "It takes roughly three minutes to boil fresh pasta.", "Italian grandmothers never put cream in carbonara.", "Cream has no place in carbonara, according to nonnas in Italy."],
  ["Learning a second language protects the brain in old age.", "Speaking another language helps keep the mind healthy as you get older.", "Children pick up accents far better than adults do.", "Kids master pronunciation much more easily than grown-ups."],
  ["Voting should be compulsory for every adult citizen.", "All grown-up citizens ought to be required to vote.", "Young people mostly get their political news from videos.", "Short clips are where the young learn about politics."],
  ["Nuclear plants produce power without burning any fuel into the air.", "A nuclear station makes electricity with no smoke or carbon coming out.", "Building a reactor takes longer than a decade.", "It is more than ten years before a new reactor is finished."],
  ["Video games improve how quickly people react.", "Reaction times get better in people who play video games.", "Game studios often make their staff work through weekends.", "Employees at game developers frequently have no days off."],
  ["Cats are happier when they can go outside.", "A cat enjoys life more if it is allowed outdoors.", "House cats kill billions of birds a year.", "Every year, pet cats cause the death of a vast number of birds."],
  ["Tourists are pushing rents up in old city centres.", "Housing in historic downtowns gets more expensive because of visitors.", "Museums earn most of their income in the summer.", "The warm months bring in the largest share of a museum's revenue."],
  ["Small farms take better care of the soil.", "The ground is treated more kindly on little farms.", "Supermarkets throw away a third of their vegetables.", "One in three vegetables ends up in the bin at the grocery store."],
  ["Space travel inspires children to study science.", "Kids take up science because rockets and astronauts excite them.", "A trip to Mars would take at least six months.", "Reaching Mars means spending half a year or more on the way."],
  ["Teenagers need more sleep than their parents.", "Adolescents have to rest longer than the adults who raise them.", "Schools that ban phones see grades go up.", "Marks improve at schools where mobiles are not allowed."],
  ["Live music brings strangers together.", "At a concert, people who never met feel connected.", "Streaming pays most musicians next to nothing.", "The majority of artists earn hardly anything from streams."],
  ["Bridges need to be inspected every two years.", "Every second year, someone has to check the state of a bridge.", "Steel became much more expensive after the war began.", "Once the fighting started, the price of steel shot up."],
  ["Doctors spend too much of their day on paperwork.", "Filling in forms eats up far too many of a physician's hours.", "Rural hospitals struggle to find nurses.", "Hospitals in the countryside have trouble hiring nursing staff."],
  ["Machines will never write poetry that moves people.", "No computer is ever going to produce a poem that touches the heart.", "Printing made books affordable for ordinary families.", "Thanks to the press, common households could finally buy books."],
];
